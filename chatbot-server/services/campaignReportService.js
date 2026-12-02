// Campaign reports: how each campaign and ad set performed (delivered, opened, clicked, unsubscribed, failed) read from the
// CampaignDelivery rows, plus the two public hooks that fill those numbers in: the open pixel and the tracked click links.
// Imported by controllers/campaignController.js and routes/campaign/campaignRouter.js.
import { StatusCodes } from 'http-status-codes'
import mongoose from 'mongoose'
import helper from '../helpers/helper.js'
import AdSet from '../models/adSet.model.js'
import Campaign from '../models/campaign.model.js'
import CampaignDelivery, { deliveryStatus } from '../models/campaignDelivery.model.js'

// Most failure reasons listed for one campaign. Used in: this file (detail).
const MAX_REASONS = 10

/**
 * Percentage (one decimal) of `part` in `whole`, or null when there is no whole yet.
 * Used in: this file (withRates).
 */
const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null)

/**
 * Adds the rates to a row of counts: delivery rate against everyone listed, and open / click / unsubscribe rates against the
 * emails that were sent. `opened` and `clicked` count people (once each), `opens` and `clicks` count every event.
 * Used in: this file (overview, detail).
 */
const withRates = (counts) => ({
  ...counts,
  deliveryRate: percent(counts.sent, counts.recipients),
  openRate: percent(counts.opened, counts.sent),
  clickRate: percent(counts.clicked, counts.sent),
  unsubscribeRate: percent(counts.unsubscribed, counts.sent),
})

/** A row of zeros. Used in: this file (sumRows, row building). */
const emptyCounts = () => ({ recipients: 0, sent: 0, failed: 0, opened: 0, opens: 0, clicked: 0, clicks: 0, unsubscribed: 0 })

/**
 * Delivery counts per ad set, as a Map from ad set id to a row of counts.
 * Used in: this file (overview, detail).
 */
const countsByAdSet = async (adSetIds) => {
  const rows = await CampaignDelivery.aggregate([
    { $match: { adSet: { $in: adSetIds } } },
    {
      $group: {
        _id: '$adSet',
        recipients: { $sum: 1 },
        sent: { $sum: { $cond: [{ $eq: ['$status', deliveryStatus.sent] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', deliveryStatus.failed] }, 1, 0] } },
        opened: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$openedAt', null] }, null] }, 1, 0] } },
        opens: { $sum: { $ifNull: ['$openCount', 0] } },
        clicked: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$clickedAt', null] }, null] }, 1, 0] } },
        clicks: { $sum: { $ifNull: ['$clickCount', 0] } },
        unsubscribed: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$unsubscribedAt', null] }, null] }, 1, 0] } },
      },
    },
  ])
  return new Map(rows.map(({ _id, ...counts }) => [String(_id), counts]))
}

/**
 * Adds a list of rows of counts together.
 * Used in: this file (overview, detail).
 */
const sumRows = (rows) =>
  rows.reduce((total, row) => Object.fromEntries(Object.keys(total).map((key) => [key, total[key] + (row[key] ?? 0)])), emptyCounts())

export const campaignReportService = {
  /**
   * Every campaign with its numbers and rates, newest first, and the totals of all of them.
   * Used in: controllers/campaignController.js (report, GET /v1/campaigns/report).
   */
  overview: async () => {
    const [campaigns, adSets] = await Promise.all([Campaign.find().sort({ createdAt: -1 }), AdSet.find().select('campaign startedAt').lean()])
    const counts = await countsByAdSet(adSets.map((adSet) => adSet._id))
    const rows = campaigns.map((campaign) => {
      const own = adSets.filter((adSet) => String(adSet.campaign) === campaign.id)
      const started = own.map((adSet) => adSet.startedAt).filter(Boolean).sort((a, b) => b - a)
      return withRates({
        id: campaign.id,
        name: campaign.name,
        objective: campaign.objective,
        adSets: own.length,
        lastSentAt: started[0] ?? null,
        ...sumRows(own.map((adSet) => counts.get(String(adSet._id)) ?? emptyCounts())),
      })
    })
    return { totals: withRates(sumRows(rows)), campaigns: rows }
  },

  /**
   * One campaign: its numbers, each ad set's numbers and the most common reasons emails failed.
   * Used in: controllers/campaignController.js (reportDetail, POST /v1/campaigns/report/detail).
   */
  detail: async ({ id }) => {
    const campaign = await Campaign.findById(id)
    if (!campaign) throw helper.httpError(StatusCodes.NOT_FOUND, 'campaign.not_found')
    const adSets = await AdSet.find({ campaign: id }).sort({ createdAt: 1 })
    const ids = adSets.map((adSet) => adSet._id)
    const [counts, reasons] = await Promise.all([
      countsByAdSet(ids),
      CampaignDelivery.aggregate([
        { $match: { adSet: { $in: ids }, status: deliveryStatus.failed } },
        { $group: { _id: { $ifNull: ['$error', ''] }, count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: MAX_REASONS },
      ]),
    ])
    const rows = adSets.map((adSet) =>
      withRates({
        id: adSet.id,
        name: adSet.name,
        status: adSet.status,
        startedAt: adSet.startedAt,
        completedAt: adSet.completedAt,
        ...(counts.get(adSet.id) ?? emptyCounts()),
      }),
    )
    return {
      campaign: { id: campaign.id, name: campaign.name, objective: campaign.objective },
      totals: withRates(sumRows(rows)),
      adSets: rows,
      failureReasons: reasons.map((row) => ({ reason: row._id || 'unknown', count: row.count })),
    }
  },

  /**
   * Counts an open for the delivery named by the tracking token (the first open also keeps its time). A bad token counts nothing.
   * Used in: routes/campaign/campaignRouter.js (GET /v1/track/open/:token.gif).
   */
  recordOpen: async (token) => {
    let payload
    try {
      payload = helper.readTrackToken(token, 'track-open')
    } catch {
      return
    }
    await bump(payload.d, 'openCount', 'openedAt')
  },

  /**
   * Counts a click (and an open, since the reader clearly saw the email) and returns the address to send the reader to, or null
   * when the token is not a valid click token or its address is not a web address.
   * Used in: routes/campaign/campaignRouter.js (GET /v1/track/click/:token).
   */
  recordClick: async (token) => {
    let payload
    try {
      payload = helper.readTrackToken(token, 'track-click')
    } catch {
      return null
    }
    if (!/^https?:\/\//i.test(payload.u ?? '')) return null
    await bump(payload.d, 'clickCount', 'clickedAt')
    await bump(payload.d, null, 'openedAt')
    return payload.u
  },
}

/**
 * Adds one to a delivery's counter (when given) and keeps the first time of an event in `timeField`.
 * Used in: this file (recordOpen, recordClick).
 */
async function bump(deliveryId, counter, timeField) {
  if (!mongoose.isValidObjectId(deliveryId)) return
  const set = { [timeField]: { $ifNull: [`$${timeField}`, '$$NOW'] } }
  if (counter) set[counter] = { $add: [{ $ifNull: [`$${counter}`, 0] }, 1] }
  await CampaignDelivery.updateOne({ _id: deliveryId }, [{ $set: set }])
}
