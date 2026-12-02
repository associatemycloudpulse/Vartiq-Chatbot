// Marketing logic: the demo-request workflow. A visitor asks for a demo (public form); an admin approves or rejects it; an
// approved request creates a time-limited 'demo' account and emails a password-setup code. Nothing a client sends can change
// a request's status or create an account: only the admin actions below do, after the server has checked the caller's role.
// Every step is written to the audit trail (services/auditService.js).
// Imported by controllers/marketingController.js.
import crypto from 'node:crypto'
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import { decodeCursor, encodeCursor } from '../helpers/cursor.js'
import helper from '../helpers/helper.js'
import DemoRequest from '../models/demoRequest.model.js'
import User from '../models/user.model.js'
import { jobId } from '../queues/queue.js'
import { auditService } from './auditService.js'
import { deliverEmail } from './mailService.js'
import { sendInviteCode } from './teamService.js'

const DAY_MS = 24 * 60 * 60 * 1000
const { open } = constant.demoRequest
const rules = constant.demoRequest

/**
 * Closes the open requests nobody decided in time (status 'expired', so they can no longer be approved) that match
 * `filter`, and records each one. Requests saved before expiry existed have no `expiresAt`: they expire by their age.
 * Returns how many were closed.
 * Used in: this file (createDemoRequest, listDemoRequests, approveDemoRequest, rejectDemoRequest).
 */
const expireStale = async (filter = {}) => {
  const now = new Date()
  const oldest = new Date(now.getTime() - rules.requestExpiryDays * DAY_MS)
  const stale = await DemoRequest.find({
    ...filter,
    status: { $in: open },
    $or: [{ expiresAt: { $lt: now } }, { expiresAt: { $exists: false }, createdAt: { $lt: oldest } }],
  })
    .select('_id email')
    .lean()
  if (!stale.length) return 0
  await DemoRequest.updateMany(
    { _id: { $in: stale.map((request) => request._id) }, status: { $in: open } },
    { status: 'expired', reviewedAt: now, $unset: { openKey: 1 } },
  )
  await Promise.all(
    stale.map((request) =>
      auditService.record({ action: 'demo_request.expired', actorLabel: 'system', target: { type: 'demo_request', id: request._id, label: request.email } }),
    ),
  )
  return stale.length
}

/**
 * The requests in client JSON format, each approved one with `account` ({ status, expiresAt, expired } of its demo
 * account), so an admin sees whether the access is still running.
 * Used in: this file (listDemoRequests and every action that returns a request).
 */
const present = async (requests) => {
  const ids = requests.filter((request) => request.user).map((request) => request.user)
  const accounts = ids.length ? await User.find({ _id: { $in: ids } }).select('status demoExpiresAt').lean() : []
  const byId = new Map(accounts.map((account) => [String(account._id), account]))
  return requests.map((request) => {
    const json = request.toJSON()
    const account = request.user && byId.get(String(request.user))
    if (account) {
      const expiresAt = account.demoExpiresAt?.getTime() ?? null
      json.account = { status: account.status, expiresAt, expired: !(expiresAt > Date.now()) }
    }
    return json
  })
}

/**
 * Loads a request after closing it if it expired, or throws 404 'marketing.demo_not_found'.
 * Used in: this file (approveDemoRequest, rejectDemoRequest, revokeDemoRequest, setDemoRequestStatus, history).
 */
const findRequest = async (id) => {
  await expireStale({ _id: id })
  const request = await DemoRequest.findById(id)
  if (!request) throw helper.httpError(StatusCodes.NOT_FOUND, 'marketing.demo_not_found')
  return request
}

/**
 * Throws unless the request is still open: 410 'marketing.demo_expired' for an expired one, else 409
 * 'marketing.demo_already_decided'.
 * Used in: this file (approveDemoRequest, rejectDemoRequest, setDemoRequestStatus).
 */
const assertOpen = (request) => {
  if (request.status === 'expired') throw helper.httpError(StatusCodes.GONE, 'marketing.demo_expired')
  if (!open.includes(request.status)) throw helper.httpError(StatusCodes.CONFLICT, 'marketing.demo_already_decided')
}

/**
 * Marks an open request decided in ONE atomic update, so two admins (or two clicks) cannot both decide it. Returns the
 * updated request, or throws 409 / 410 when someone else got there first.
 * Used in: this file (approveDemoRequest, rejectDemoRequest).
 */
const claim = async (id, admin, status, reviewNote = '') => {
  const claimed = await DemoRequest.findOneAndUpdate(
    { _id: id, status: { $in: open } },
    { status, reviewedBy: admin._id, reviewedAt: new Date(), reviewNote, $unset: { openKey: 1 } },
    { returnDocument: 'after' },
  )
  if (!claimed) {
    assertOpen(await findRequest(id))
    throw helper.httpError(StatusCodes.CONFLICT, 'marketing.demo_already_decided')
  }
  return claimed
}

/**
 * Marketing service methods. Used in: controllers/marketingController.js.
 */
export const marketingService = {
  /**
   * Public form: keeps one open request per email. A repeat is NOT saved (and the visitor is not told): while an open request
   * exists, for an email that already has an account, or within constant.demoRequest.rejectCooldownDays of a rejection.
   * The answer is always the same, so the form cannot be used to find out who has an account or was rejected. Only the
   * validated form fields are stored: the status, expiry and account fields can never come from the client.
   * Returns { received: true }.
   * Used in: controllers/marketingController.js (createDemoRequest, POST /v1/marketing/demo-request).
   */
  createDemoRequest: async (body, { ip } = {}) => {
    const { email } = body
    const target = { type: 'demo_request', label: email }
    // `existing` is the open request the repeat was held against, so the repeat shows in that request's history.
    const ignored = async (reason, existing) => {
      await auditService.record({ action: 'demo_request.duplicate_ignored', actorLabel: 'visitor', target: { ...target, id: existing?._id }, meta: { reason }, ip })
      return { received: true }
    }

    await expireStale({ email })
    const openRequest = await DemoRequest.exists({ email, status: { $in: open } })
    if (openRequest) return ignored('open_request', openRequest)
    if (await User.exists({ email })) return ignored('account_exists')
    const cooldownStart = new Date(Date.now() - rules.rejectCooldownDays * DAY_MS)
    if (await DemoRequest.exists({ email, status: 'rejected', reviewedAt: { $gt: cooldownStart } })) return ignored('rejected_recently')

    let request
    try {
      request = await DemoRequest.create({
        name: body.name,
        email,
        company: body.company,
        teamSize: body.teamSize,
        message: body.message,
        status: 'new',
        openKey: email,
        expiresAt: new Date(Date.now() + rules.requestExpiryDays * DAY_MS),
      })
    } catch (err) {
      // Two submissions for the same email at the same moment: the unique index on openKey let only one in.
      if (err.code === 11000) return ignored('open_request', await DemoRequest.exists({ email, status: { $in: open } }))
      throw err
    }
    await auditService.record({ action: 'demo_request.created', actorLabel: 'visitor', target: { ...target, id: request._id }, ip })
    return { received: true }
  },

  /**
   * One page of demo requests, newest first. `status` keeps one status ('all' = every one); `q` keeps the
   * requests whose name, email, company or message contains the text (taken literally, ignoring capitals). `before` is
   * the `nextCursor` of the previous page (none = the first page). Returns { requests, hasMore, nextCursor } and, on the
   * first page only, `counts` ({ all, new }: every request whatever the filters, for the page header). Open requests past
   * their expiry are closed first.
   * Used in: controllers/marketingController.js (listDemoRequests, GET /v1/demo-requests/list).
   */
  listDemoRequests: async ({ status = 'all', q = '', before, limit = constant.demoRequestPaging.pageSize } = {}) => {
    await expireStale()
    const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    const filter = {
      ...(status !== 'all' && { status }),
      ...(pattern && { $or: [{ name: pattern }, { email: pattern }, { company: pattern }, { message: pattern }] }),
    }
    const cursor = before ? decodeCursor(before, ['int', 'id']) : null
    let page = filter
    if (cursor) {
      const at = new Date(cursor[0])
      page = { $and: [filter, { $or: [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: cursor[1] } }] }] }
    }
    const [found, all, fresh] = await Promise.all([
      DemoRequest.find(page)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1),
      cursor ? undefined : DemoRequest.countDocuments(),
      cursor ? undefined : DemoRequest.countDocuments({ status: 'new' }),
    ])
    const shown = found.slice(0, limit)
    const hasMore = found.length > limit
    return {
      requests: await present(shown),
      hasMore,
      nextCursor: hasMore ? encodeCursor([shown.at(-1).createdAt.getTime(), shown.at(-1).id]) : null,
      ...(!cursor && { counts: { all, new: fresh } }),
    }
  },

  /**
   * Moves an OPEN request between 'new' and 'contacted'. A decided or expired request cannot be changed (409 / 410).
   * Used in: controllers/marketingController.js (setDemoRequestStatus, POST /v1/demo-requests/status).
   */
  setDemoRequestStatus: async (admin, { id, status }, { ip } = {}) => {
    const request = await DemoRequest.findOneAndUpdate({ _id: id, status: { $in: open } }, { status }, { returnDocument: 'after' })
    if (!request) {
      assertOpen(await findRequest(id))
      throw helper.httpError(StatusCodes.NOT_FOUND, 'marketing.demo_not_found')
    }
    await auditService.record({ action: 'demo_request.status_changed', actor: admin, target: { type: 'demo_request', id: request._id, label: request.email }, meta: { status }, ip })
    return (await present([request]))[0]
  },

  /**
   * Approves an open request: creates a demo account for the requester (role 'demo', active until
   * constant.demoRequest.accountDays from now, with a random password nobody knows) and emails a password-setup code valid
   * for constant.demoRequest.inviteHours. The request is claimed atomically first. If the account cannot be created or the
   * email cannot be sent, everything is undone and the request is open again (nothing is half-approved). 409
   * 'auth.email_exist' when an account already uses the email.
   * Used in: controllers/marketingController.js (approveDemoRequest, POST /v1/demo-requests/approve).
   */
  approveDemoRequest: async (admin, { id }, { ip } = {}) => {
    const request = await findRequest(id)
    assertOpen(request)
    if (await User.exists({ email: request.email })) throw helper.httpError(StatusCodes.CONFLICT, 'auth.email_exist')

    const previousStatus = request.status
    await claim(id, admin, 'approved')

    let user
    try {
      user = await User.create({
        name: request.name,
        email: request.email,
        company: request.company,
        role: constant.role.demo,
        status: constant.userStatus.active,
        demoExpiresAt: new Date(Date.now() + rules.accountDays * DAY_MS),
        password: crypto.randomBytes(32).toString('base64url'),
      })
      await DemoRequest.updateOne({ _id: id }, { user: user._id })
      await sendInviteCode(user, {
        expiresMinutes: rules.inviteHours * 60,
        subject: (code) => `${code} is your Vartiq demo access code`,
        heading: 'Your demo access is approved',
        signInPath: '/customer/login',
        intro: `Your demo request was approved. Your access lasts ${rules.accountDays} days. Use this verification code to set your password:`,
      })
    } catch (err) {
      // Undo: no account, and the request is open again (sendInviteCode already removes the account when the email fails).
      if (user) await User.deleteOne({ _id: user._id })
      const reopened = await DemoRequest.updateOne(
        { _id: id, status: 'approved' },
        { status: previousStatus, openKey: request.email, $unset: { reviewedBy: 1, reviewedAt: 1, user: 1 } },
      ).catch(() => null)
      // Someone submitted a new request for this email while it was claimed: keep the old one closed instead.
      if (!reopened) await DemoRequest.updateOne({ _id: id, status: 'approved' }, { status: 'expired', $unset: { user: 1 } })
      if (err.code === 11000) throw helper.httpError(StatusCodes.CONFLICT, 'auth.email_exist')
      throw err
    }

    const target = { type: 'demo_request', id: request._id, label: request.email }
    await auditService.record({ action: 'demo_request.approved', actor: admin, target, meta: { accountExpiresAt: user.demoExpiresAt }, ip })
    await auditService.record({ action: 'demo_account.created', actor: admin, target: { type: 'user', id: user._id, label: user.email }, meta: { role: user.role }, ip })
    return (await present([await DemoRequest.findById(id)]))[0]
  },

  /**
   * Rejects an open request with an optional reason (kept for admins only; the requester gets a short, generic email when
   * mail is set up). No account is created. The same email cannot open a new request for
   * constant.demoRequest.rejectCooldownDays.
   * Used in: controllers/marketingController.js (rejectDemoRequest, POST /v1/demo-requests/reject).
   */
  rejectDemoRequest: async (admin, { id, reason = '' }, { ip } = {}) => {
    assertOpen(await findRequest(id))
    const request = await claim(id, admin, 'rejected', reason)
    await auditService.record({
      action: 'demo_request.rejected',
      actor: admin,
      target: { type: 'demo_request', id: request._id, label: request.email },
      meta: reason ? { reason } : undefined,
      ip,
    })
    if (helper.isEmailConfigured()) {
      try {
        await deliverEmail(
          {
            to: request.email,
            subject: 'About your Vartiq demo request',
            heading: 'Your demo request',
            content: `<p>Hi ${helper.escapeHtml(request.name)},</p><p>Thank you for your interest in Vartiq. We are not able to set up a demo for this request right now.</p>`,
          },
          { jobId: jobId('demo-rejected', request.id, Date.now()) },
        )
      } catch (err) {
        console.error(`[demo] Could not email the rejection to ${request.email}: ${err.message}`)
      }
    }
    return (await present([request]))[0]
  },

  /**
   * Withdraws an approved demo: the request becomes 'revoked' and the demo account is made inactive at once (its sessions
   * stop working on the next request). 409 'marketing.demo_not_revocable' for a request that is not approved.
   * Used in: controllers/marketingController.js (revokeDemoRequest, POST /v1/demo-requests/revoke).
   */
  revokeDemoRequest: async (admin, { id }, { ip } = {}) => {
    const request = await DemoRequest.findOneAndUpdate(
      { _id: id, status: 'approved' },
      { status: 'revoked', reviewedBy: admin._id, reviewedAt: new Date() },
      { returnDocument: 'after' },
    )
    if (!request) {
      if (!(await DemoRequest.exists({ _id: id }))) throw helper.httpError(StatusCodes.NOT_FOUND, 'marketing.demo_not_found')
      throw helper.httpError(StatusCodes.CONFLICT, 'marketing.demo_not_revocable')
    }
    if (request.user) {
      // Only a demo account is ever touched here, whatever the request points at. passwordChangedAt also ends older tokens.
      await User.updateOne(
        { _id: request.user, role: constant.role.demo },
        { status: constant.userStatus.inactive, passwordChangedAt: new Date(Date.now() - 1000) },
      )
    }
    await auditService.record({ action: 'demo_request.revoked', actor: admin, target: { type: 'demo_request', id: request._id, label: request.email }, ip })
    return (await present([request]))[0]
  },

  /**
   * The audit trail of one request (what happened, who did it, when), newest first.
   * Used in: controllers/marketingController.js (history, POST /v1/demo-requests/history).
   */
  history: async ({ id }) => {
    if (!(await DemoRequest.exists({ _id: id }))) throw helper.httpError(StatusCodes.NOT_FOUND, 'marketing.demo_not_found')
    return { entries: await auditService.history('demo_request', id) }
  },

  /**
   * Deletes a demo request (the account it created, if any, stays: revoke it first to end the access).
   * Used in: controllers/marketingController.js (removeDemoRequest, POST /v1/demo-requests/delete).
   */
  removeDemoRequest: async (admin, { id }, { ip } = {}) => {
    const request = await DemoRequest.findByIdAndDelete(id)
    if (!request) throw helper.httpError(StatusCodes.NOT_FOUND, 'marketing.demo_not_found')
    await auditService.record({ action: 'demo_request.deleted', actor: admin, target: { type: 'demo_request', id: request._id, label: request.email }, meta: { status: request.status }, ip })
    return { id }
  },
}
