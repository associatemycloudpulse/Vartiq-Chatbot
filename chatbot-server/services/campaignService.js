// Campaigns and ad sets (Campaign + AdSet models): a campaign groups ad sets; an ad set emails its audience of contacts.
// Only admins use this. Launching marks the ad set "running" and starts a "send-ad-set" job (queues/queue.js: a worker
// with Redis, else this process) that emails the contacts one by one, keeping one CampaignDelivery row per contact so a
// retried or resumed send never emails anyone twice. A scheduler started by app.js starts scheduled ones when due.
// Imported by controllers/campaignController.js, app.js (startCampaignScheduler) and tests.
import { StatusCodes } from 'http-status-codes'
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import { createWakeTimer } from '../helpers/wakeTimer.js'
import { NO_AUDIENCE, cleanImportRow, rowNumberOf } from '../helpers/campaignImport.js'
import helper from '../helpers/helper.js'
import AdSet from '../models/adSet.model.js'
import CampaignDelivery, { deliveryStatus } from '../models/campaignDelivery.model.js'
import Campaign from '../models/campaign.model.js'
import Contact from '../models/contact.model.js'
import { jobId, runJob, withTimeout } from '../queues/queue.js'

const { adSetStatus, sendDelayMs } = constant.campaign
// Longest wait for the mail server to take one campaign email. Used in: this file (deliverAdSet).
const EMAIL_TIMEOUT_MS = 30 * 1000

/**
 * Escapes text for a RegExp, so a company name such as "A+B (Ltd)" is matched literally.
 * Used in: this file (audienceFilter).
 */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Mongo filter for an audience: contacts with an email address who have not unsubscribed, narrowed to those with
 * any of the tags and/or the company (exact, case-insensitive; contact tags keep the capitals they were typed with).
 * An empty audience means every subscribed contact with an email.
 * Used in: this file (countAudience, deliver).
 */
const audienceFilter = ({ labels = [], company = '' } = {}) => {
  const filter = { email: { $type: 'string' }, unsubscribedAt: null }
  if (labels.length) filter.labels = { $in: labels.map((label) => new RegExp(`^${escapeRegex(label)}$`, 'i')) }
  if (company) filter.company = new RegExp(`^${escapeRegex(company)}$`, 'i')
  return filter
}

/**
 * Number of contacts that would receive an ad set with this audience.
 * Used in: this file (audience, launch).
 */
const countAudience = (audience) => Contact.countDocuments(audienceFilter(audience))

/**
 * Fills {{contact_name}} and {{contact_first_name}} with the contact's name.
 * Used in: this file (deliverAdSet, renderBody).
 */
const fillPlaceholders = (text, contact) =>
  text.replaceAll('{{contact_name}}', contact.name).replaceAll('{{contact_first_name}}', contact.name.split(' ')[0])

/**
 * Turns the personalised body into safe HTML (escaped, paragraphs and line breaks kept). Web addresses in it become links that
 * count a click for this delivery (helper.trackClickUrl) and then open the address.
 * Used in: this file (deliverAdSet).
 */
const renderBody = (body, contact, deliveryId) =>
  helper
    .escapeHtml(fillPlaceholders(body, contact))
    .replace(/https?:\/\/[^\s<]+/g, (match) => {
      // Trailing punctuation belongs to the sentence, not to the address.
      const address = match.replace(/[.,;:!?)]+$/, '')
      const rest = match.slice(address.length)
      const target = address.replaceAll('&amp;', '&')
      return `<a href="${helper.trackClickUrl(deliveryId, target)}" style="color:#7c5cff">${address}</a>${rest}`
    })
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replaceAll('\n', '<br />')}</p>`)
    .join('')

/**
 * Footer and mail headers that let a contact unsubscribe: a visible link, and the List-Unsubscribe headers mail
 * programs use for their own "Unsubscribe" button (one click, no sign-in).
 * Used in: this file (deliverAdSet).
 */
const unsubscribeParts = (contact) => {
  const url = helper.unsubscribeUrl(contact._id)
  return {
    footer: `You are receiving this email because you are a contact of this business. <a href="${url}" style="color:#7c5cff">Unsubscribe</a> from these emails.`,
    headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }
}

/**
 * Writes the ad set's recipient list (one CampaignDelivery row per contact in the audience) the first time sending
 * starts. Later runs of the same send (a retry, a resume after a restart) find the list and leave it as it is.
 * Used in: this file (deliverAdSet).
 */
const listRecipients = async (adSet) => {
  if (adSet.recipientsListedAt) return
  const contacts = await Contact.find(audienceFilter(adSet.audience)).select('name email').lean()
  if (contacts.length) {
    const rows = contacts.map((contact) => ({ adSet: adSet._id, contact: contact._id, name: contact.name, email: contact.email }))
    // ordered: false keeps going past rows a crashed earlier run already wrote (duplicate key on adSet + contact).
    await CampaignDelivery.insertMany(rows, { ordered: false }).catch((err) => {
      // Mongoose reports each failed row as { err, index }; the driver's own errors carry .code directly.
      const codes = [].concat(err.writeErrors ?? err).map((writeError) => writeError.code ?? writeError.err?.code)
      if (!codes.every((code) => code === 11000)) throw err
    })
  }
  await AdSet.updateOne({ _id: adSet._id }, { recipientsListedAt: new Date() })
}

/**
 * The ad set's total / sent / failed numbers counted from its delivery rows, as an AdSet update.
 * Used in: this file (deliverAdSet, failAdSet).
 */
const countDeliveries = async (adSetId) => {
  const rows = await CampaignDelivery.aggregate([
    { $match: { adSet: new mongoose.Types.ObjectId(String(adSetId)) } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ])
  const count = Object.fromEntries(rows.map((row) => [row._id, row.count]))
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  return { 'stats.total': total, 'stats.sent': count[deliveryStatus.sent] ?? 0, 'stats.failed': count[deliveryStatus.failed] ?? 0 }
}

/**
 * Emails every contact of a running ad set, then marks it completed. Safe to run again for the same ad set, and by two
 * workers at once: each contact's row is claimed (pending → sending) before its email goes out, so nobody is emailed
 * twice. A row found still "sending" when a run starts belonged to a run that stopped mid-email; it is marked failed
 * rather than sent again, since that email may already have gone out. A failed email only counts as failed; the loop
 * goes on. `send` is helper.sendEmail unless a test passes another one.
 * Used in: this file (startSending) and jobs/processors.js (the "send-ad-set" job).
 */
export const deliverAdSet = async (adSetId, send = helper.sendEmail) => {
  const adSet = await AdSet.findById(adSetId)
  if (adSet?.status !== adSetStatus.running) return
  await listRecipients(adSet)
  await CampaignDelivery.updateMany(
    { adSet: adSet._id, status: deliveryStatus.sending },
    { status: deliveryStatus.failed, error: 'interrupted before the mail server confirmed it' },
  )
  await AdSet.updateOne({ _id: adSet._id }, await countDeliveries(adSet._id))

  for (;;) {
    const delivery = await CampaignDelivery.findOneAndUpdate(
      { adSet: adSet._id, status: deliveryStatus.pending },
      { status: deliveryStatus.sending },
      { sort: { _id: 1 }, returnDocument: 'after' },
    )
    if (!delivery) break
    const contact = { _id: delivery.contact, name: delivery.name, email: delivery.email }
    let outcome
    try {
      const subject = fillPlaceholders(adSet.subject, contact)
      // The tracking pixel at the end counts an open when the mail program loads images.
      const pixel = `<img src="${helper.trackOpenUrl(delivery._id)}" width="1" height="1" alt="" style="display:block;border:0" />`
      await withTimeout(
        send({ to: contact.email, subject, heading: subject, content: renderBody(adSet.body, contact, delivery._id) + pixel, ...unsubscribeParts(contact) }),
        EMAIL_TIMEOUT_MS,
        'Sending the email',
      )
      outcome = { status: deliveryStatus.sent, sentAt: new Date() }
    } catch (err) {
      outcome = { status: deliveryStatus.failed, error: err.message.slice(0, 500) }
      console.error(`Campaign email to ${contact.email} failed: ${err.message}`)
    }
    await CampaignDelivery.updateOne({ _id: delivery._id }, outcome)
    // Live progress; stops when the ad set was deleted while sending.
    const counter = outcome.status === deliveryStatus.sent ? 'stats.sent' : 'stats.failed'
    const alive = await AdSet.updateOne({ _id: adSet._id, status: adSetStatus.running }, { $inc: { [counter]: 1 } })
    if (!alive.matchedCount) return
    if (sendDelayMs) await new Promise((resolve) => setTimeout(resolve, sendDelayMs))
  }
  await AdSet.updateOne(
    { _id: adSet._id, status: adSetStatus.running },
    { ...(await countDeliveries(adSet._id)), status: adSetStatus.completed, completedAt: new Date() },
  )
}

/**
 * Closes an ad set whose send job failed for the last time: contacts not reached yet count as failed, and it is marked
 * completed, so it does not stay "running" forever. Used in: jobs/processors.js (onFinalFailure of "send-ad-set").
 */
export const failAdSet = async (adSetId) => {
  await CampaignDelivery.updateMany(
    { adSet: adSetId, status: { $in: [deliveryStatus.pending, deliveryStatus.sending] } },
    { status: deliveryStatus.failed, error: 'the send job failed' },
  )
  await AdSet.updateOne(
    { _id: adSetId, status: adSetStatus.running },
    { ...(await countDeliveries(adSetId)), status: adSetStatus.completed, completedAt: new Date() },
  )
}

/**
 * Starts sending a running ad set: as a "send-ad-set" job (one job id per ad set, so it is never queued twice), or
 * right here when a test passes its own `send`. Returns the job id (null when run here).
 * Used in: this file (launch, runDueAdSets, startCampaignScheduler).
 */
const startSending = async (adSetId, send) => {
  if (send) {
    deliverAdSet(adSetId, send).catch((err) => console.error(`Campaign send failed: ${err.message}`))
    return null
  }
  return (await runJob('campaigns', 'send-ad-set', { adSetId: String(adSetId) }, { jobId: jobId('adset', adSetId) })).jobId
}

/**
 * Starts the scheduled ad sets that are due: each one is claimed atomically (scheduled → running), so two
 * checks can never send the same ad set twice. Returns the number started.
 * Used in: this file (startCampaignScheduler) and tests.
 */
export const runDueAdSets = async (send) => {
  let started = 0
  for (;;) {
    const adSet = await AdSet.findOneAndUpdate(
      { status: adSetStatus.scheduled, scheduledAt: { $lte: new Date() } },
      { status: adSetStatus.running, startedAt: new Date() },
    )
    if (!adSet) return started
    started += 1
    await startSending(adSet.id, send)
  }
}

/**
 * When the next scheduled ad set is due (a Date), or null when none is scheduled.
 * Used in: this file (the wake timer, startCampaignScheduler).
 */
const nextScheduled = async () => (await AdSet.findOne({ status: adSetStatus.scheduled }).sort({ scheduledAt: 1 }).select('scheduledAt').lean())?.scheduledAt ?? null

// Sends what is due, then sleeps until the next scheduled ad set (no polling). Used in: this file (launch, startCampaignScheduler).
const waker = createWakeTimer(async () => {
  await runDueAdSets()
  return nextScheduled()
}, 'campaign')

/**
 * Resumes the ad sets a restart left "running" (their delivery rows say who is still pending; with Redis the job is
 * usually still queued and this adds nothing), then arms the scheduler for the scheduled ones. After that the timer
 * sleeps until the next scheduled ad set, and is woken again when a new one is scheduled (launch).
 * Used in: app.js (after the database connects).
 */
export const startCampaignScheduler = () => {
  AdSet.find({ status: adSetStatus.running })
    .select('_id')
    .lean()
    .then((running) => Promise.all(running.map((adSet) => startSending(adSet._id))))
    .then(nextScheduled)
    .then((next) => next && waker.arm(next))
    .catch((err) => console.error(`Campaign recovery failed: ${err.message}`))
}

/**
 * Loads an ad set or throws 404.
 * Used in: this file (saveAdSet, removeAdSet).
 */
const findAdSet = async (id) => {
  const adSet = await AdSet.findById(id)
  if (!adSet) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.adset_not_found')
  return adSet
}

// Server errors (message keys) an import row can run into, as the reason codes the React app translates. Anything else becomes
// 'failed'. Used in: this file (importReason).
const IMPORT_REASONS = {
  'campaign.limit_reached': 'campaign_limit_reached',
  'campaign.adset_limit_reached': 'adset_limit_reached',
  'campaign.not_found': 'campaign_not_found',
}

/**
 * The reason code of an error met while importing a row.
 * Used in: this file (importCampaign).
 */
const importReason = (error) => IMPORT_REASONS[error?.message] ?? 'failed'

/**
 * Imports one group of rows that share a campaign_key. The first good row names the campaign (campaign_name, objective) and a row that
 * disagrees with it is skipped. The campaign is created once, through campaignService.save, unless `campaignId` names the campaign an
 * earlier part of the same upload made; every good row then becomes a draft ad set through campaignService.saveAdSet, so the campaign
 * and ad-set limits, the stored fields and the default audience are the ones the New Campaign / New Ad Set forms use. Nothing is
 * launched, scheduled with the sender or emailed: a schedule is only stored on the draft, as the New Ad Set form does.
 * A bad row is reported with its spreadsheet line; a campaign that cannot be created reports all of its rows.
 * Returns { campaignId, createdCampaign, created, skipped, errors: [{ row, reason }] }.
 * Used in: this file (campaignService.importCampaigns).
 */
const importCampaign = async (user, { campaignId, rows }, now) => {
  const errors = []
  const good = []
  let head = null
  rows.forEach((row, index) => {
    const rowNumber = rowNumberOf(row, index)
    const { fields, reason } = cleanImportRow(row, now)
    if (reason) return errors.push({ row: rowNumber, reason })
    head ??= fields
    if (fields.key !== head.key || fields.campaignName !== head.campaignName || fields.objective !== head.objective) {
      return errors.push({ row: rowNumber, reason: 'campaign_conflict' })
    }
    return good.push({ row: rowNumber, fields })
  })
  if (!good.length) return { campaignId: campaignId ?? null, createdCampaign: false, created: 0, skipped: errors.length, errors }

  let id = campaignId
  let createdCampaign = false
  if (id) {
    if (!(await Campaign.exists({ _id: id }))) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.not_found')
  } else {
    try {
      id = (await campaignService.save(user, { name: head.campaignName, objective: head.objective, description: '' })).id
      createdCampaign = true
    } catch (error) {
      // Nothing was created: a limit error is reported on every row, anything unexpected fails the request (it can be retried).
      if (!IMPORT_REASONS[error?.message]) throw error
      good.forEach(({ row }) => errors.push({ row, reason: importReason(error) }))
      return { campaignId: null, createdCampaign: false, created: 0, skipped: errors.length, errors }
    }
  }

  let created = 0
  for (const { row, fields } of good) {
    try {
      await campaignService.saveAdSet({
        campaignId: id,
        name: fields.adSetName,
        audience: NO_AUDIENCE,
        subject: fields.subject,
        body: fields.body,
        scheduledAt: fields.scheduledAt,
      })
      created += 1
    } catch (error) {
      // The campaign exists by now, so a failed ad set is reported on its own row and the rest carry on.
      errors.push({ row, reason: importReason(error) })
    }
  }
  return { campaignId: id, createdCampaign, created, skipped: errors.length, errors: errors.sort((a, b) => a.row - b.row) }
}

/**
 * Campaign service methods. Used in: controllers/campaignController.js.
 */
export const campaignService = {
  /**
   * Every campaign, newest first, with its ad-set count and the summed delivery numbers.
   * Used in: controllers/campaignController.js (list, GET /v1/campaigns/list).
   */
  list: async () => {
    const [campaigns, totals] = await Promise.all([
      Campaign.find().sort({ createdAt: -1 }),
      AdSet.aggregate([
        {
          $group: {
            _id: '$campaign',
            adSets: { $sum: 1 },
            running: { $sum: { $cond: [{ $eq: ['$status', adSetStatus.running] }, 1, 0] } },
            total: { $sum: '$stats.total' },
            sent: { $sum: '$stats.sent' },
            failed: { $sum: '$stats.failed' },
          },
        },
      ]),
    ])
    const byCampaign = new Map(totals.map((row) => [String(row._id), row]))
    return campaigns.map((campaign) => {
      const row = byCampaign.get(campaign.id)
      return {
        ...campaign.toJSON(),
        adSetCount: row?.adSets ?? 0,
        running: (row?.running ?? 0) > 0,
        stats: { total: row?.total ?? 0, sent: row?.sent ?? 0, failed: row?.failed ?? 0 },
      }
    })
  },

  /**
   * One campaign with all its ad sets (oldest first).
   * Used in: controllers/campaignController.js (detail, POST /v1/campaigns/detail).
   */
  detail: async ({ id }) => {
    const campaign = await Campaign.findById(id)
    if (!campaign) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.not_found')
    const adSets = await AdSet.find({ campaign: id }).sort({ createdAt: 1 })
    return { campaign: campaign.toJSON(), adSets: adSets.map((adSet) => adSet.toJSON()) }
  },

  /**
   * Creates a campaign, or updates the one with `id`. The workspace keeps at most constant.campaign.maxCampaigns.
   * Used in: controllers/campaignController.js (save, POST /v1/campaigns/save).
   */
  save: async (user, { id, name, objective, description }) => {
    if (!id) {
      if ((await Campaign.estimatedDocumentCount()) >= constant.campaign.maxCampaigns) {
        throw helper.httpError(StatusCodes.BAD_REQUEST, 'campaign.limit_reached')
      }
      return (await Campaign.create({ name, objective, description, createdBy: user._id })).toJSON()
    }
    const campaign = await Campaign.findById(id)
    if (!campaign) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.not_found')
    Object.assign(campaign, { name, objective, description })
    await campaign.save()
    return campaign.toJSON()
  },

  /**
   * Deletes a campaign and its ad sets; refused while one of them is sending.
   * Used in: controllers/campaignController.js (remove, POST /v1/campaigns/delete).
   */
  remove: async ({ id }) => {
    if (await AdSet.exists({ campaign: id, status: adSetStatus.running })) {
      throw helper.httpError(StatusCodes.CONFLICT, 'campaign.has_running')
    }
    const campaign = await Campaign.findByIdAndDelete(id)
    if (!campaign) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.not_found')
    const adSetIds = (await AdSet.find({ campaign: id }).select('_id').lean()).map((adSet) => adSet._id)
    await Promise.all([AdSet.deleteMany({ campaign: id }), CampaignDelivery.deleteMany({ adSet: { $in: adSetIds } })])
    return { id }
  },

  /**
   * How many contacts an audience reaches (shown while the admin picks tags / company).
   * Used in: controllers/campaignController.js (audience, POST /v1/ad-sets/audience).
   */
  audience: async ({ audience }) => ({ count: await countAudience(audience) }),

  /**
   * Checks the rows of an uploaded Excel / CSV file for the import preview; nothing is saved. Each row gets its spreadsheet line, the
   * reason it would be refused (null when it is fine) and `existing`: a campaign with the same name is already there (the import still
   * creates a new one, so uploading a file twice makes two copies).
   * Used in: controllers/campaignController.js (checkImport, POST /v1/campaigns/import/check).
   */
  checkImport: async ({ rows }) => {
    const now = Date.now()
    const checked = rows.map((row, index) => {
      const { fields, reason } = cleanImportRow(row, now)
      return { row: rowNumberOf(row, index), reason: reason ?? null, name: fields?.campaignName ?? null }
    })
    const names = [...new Set(checked.filter((item) => !item.reason).map((item) => item.name))]
    const known = new Set(names.length ? await Campaign.distinct('name', { name: { $in: names } }) : [])
    return { results: checked.map(({ name, ...item }) => ({ ...item, existing: !item.reason && known.has(name) })) }
  },

  /**
   * Imports the groups of rows of an uploaded file, one group per campaign (see importCampaign). Returns { results }, one entry per group
   * in the order sent: { campaignId, createdCampaign, created, skipped, errors }.
   * Used in: controllers/campaignController.js (importMany, POST /v1/campaigns/import).
   */
  importCampaigns: async (user, { campaigns }) => {
    const now = Date.now()
    const results = []
    for (const group of campaigns) results.push(await importCampaign(user, group, now))
    return { results }
  },

  /**
   * Creates an ad set in a campaign, or updates the draft with `id`. A schedule time is only stored here; the ad set
   * goes out when it is launched.
   * Used in: controllers/campaignController.js (saveAdSet, POST /v1/ad-sets/save).
   */
  saveAdSet: async ({ id, campaignId, name, audience, subject, body, scheduledAt }) => {
    const fields = { name, audience, subject, body, scheduledAt: scheduledAt ? new Date(scheduledAt) : null }
    if (!id) {
      if (!(await Campaign.exists({ _id: campaignId }))) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.not_found')
      if ((await AdSet.countDocuments({ campaign: campaignId })) >= constant.campaign.maxAdSetsPerCampaign) {
        throw helper.httpError(StatusCodes.BAD_REQUEST, 'campaign.adset_limit_reached')
      }
      return (await AdSet.create({ campaign: campaignId, ...fields })).toJSON()
    }
    const adSet = await findAdSet(id)
    if (adSet.status !== adSetStatus.draft) throw helper.httpError(StatusCodes.CONFLICT, 'campaign.adset_locked')
    Object.assign(adSet, fields)
    await adSet.save()
    return adSet.toJSON()
  },

  /**
   * Deletes an ad set unless it is sending.
   * Used in: controllers/campaignController.js (removeAdSet, POST /v1/ad-sets/delete).
   */
  removeAdSet: async ({ id }) => {
    const adSet = await findAdSet(id)
    if (adSet.status === adSetStatus.running) throw helper.httpError(StatusCodes.CONFLICT, 'campaign.adset_running')
    await Promise.all([adSet.deleteOne(), CampaignDelivery.deleteMany({ adSet: adSet._id })])
    return { id }
  },

  /**
   * Launches a draft ad set. With a schedule time it becomes "scheduled" (the scheduler sends it when due); without
   * one it starts sending now. Needs email set up on the server and at least one contact in the audience.
   * Used in: controllers/campaignController.js (launch, POST /v1/ad-sets/launch).
   */
  launch: async ({ id }, send) => {
    const adSet = await findAdSet(id)
    if (adSet.status !== adSetStatus.draft) throw helper.httpError(StatusCodes.CONFLICT, 'campaign.adset_not_launchable')
    if (!helper.isEmailConfigured() && !send) throw helper.httpError(StatusCodes.BAD_REQUEST, 'campaign.email_not_configured')
    if (!(await countAudience(adSet.audience))) throw helper.httpError(StatusCodes.BAD_REQUEST, 'campaign.no_audience')

    const scheduled = Boolean(adSet.scheduledAt)
    if (scheduled && adSet.scheduledAt.getTime() <= Date.now()) {
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'campaign.schedule_in_past')
    }

    // Claimed atomically (draft → scheduled / running): of two launches arriving together — even on different server
    // processes — only one moves the ad set out of draft, so it can never be sent twice.
    const claimed = await AdSet.findOneAndUpdate(
      { _id: adSet._id, status: adSetStatus.draft },
      scheduled ? { status: adSetStatus.scheduled } : { status: adSetStatus.running, startedAt: new Date() },
      { returnDocument: 'after' },
    )
    if (!claimed) throw helper.httpError(StatusCodes.CONFLICT, 'campaign.adset_not_launchable')

    if (scheduled) {
      waker.arm(claimed.scheduledAt)
      return { adSet: claimed.toJSON(), scheduled: true }
    }
    const job = await startSending(claimed.id, send)
    return { adSet: claimed.toJSON(), scheduled: false, jobId: job }
  },

  /**
   * Sending progress of an ad set, for polling after a launch: its status and the total / sent / failed / pending counts.
   * Used in: controllers/campaignController.js (progress, POST /v1/ad-sets/progress).
   */
  progress: async ({ id }) => {
    const adSet = await findAdSet(id)
    const { total, sent, failed } = adSet.stats
    return { id: adSet.id, status: adSet.status, total, sent, failed, pending: Math.max(0, total - sent - failed), completedAt: adSet.completedAt }
  },

  /**
   * Cancels a scheduled ad set; it goes back to a draft so it can be edited and launched again.
   * Used in: controllers/campaignController.js (cancel, POST /v1/ad-sets/cancel).
   */
  cancel: async ({ id }) => {
    const adSet = await AdSet.findOneAndUpdate(
      { _id: id, status: adSetStatus.scheduled },
      { status: adSetStatus.draft },
      { returnDocument: 'after' },
    )
    if (!adSet) throw helper.httpError(StatusCodes.CONFLICT, 'campaign.adset_not_cancellable')
    return adSet.toJSON()
  },
}
