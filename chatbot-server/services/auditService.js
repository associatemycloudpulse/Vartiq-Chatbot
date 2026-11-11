// Writes and reads the audit trail (models/auditLog.model.js). Recording never breaks the action it describes: a failed
// write is logged and the caller carries on, because refusing a decision over a log line would be worse for the admin.
// Imported by services/marketingService.js, authService.js, teamService.js, conversationService.js, assignmentService.js,
// channelService.js, profileService.js, workspaceService.js, controllers/systemController.js and app.js (startAuditPrune).
// Entries are never changed, and no request can delete one: the only deletion is the retention timer below, which removes
// entries older than AUDIT_RETENTION_DAYS and records that it did.
import { env } from '../config/env.js'
import constant from '../helpers/constant.js'
import { decodeCursor, encodeCursor } from '../helpers/cursor.js'
import AuditLog from '../models/auditLog.model.js'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The UTC instant a calendar day (YYYY-MM-DD) starts in the viewer's time zone (`tzOffset`: minutes behind UTC, as
 * Date#getTimezoneOffset gives it), the same rule as the reports.
 * Used in: this file (list).
 */
const startOfLocalDay = (day, tzOffset) => Date.parse(`${day}T00:00:00Z`) + tzOffset * 60 * 1000

/**
 * Case-insensitive pattern that matches `text` literally (a typed '.*' means those two characters, not 'anything').
 * Used in: this file (list).
 */
const containing = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')

/**
 * Adds one entry. `actor` is the signed-in user (or null for a visitor / the system, then `actorLabel` names it);
 * `target` is { type, id, label }. `meta` must hold only small, non-secret facts. Resolves with nothing; never throws.
 * Used in: services/marketingService.js (every demo request step), services/authService.js (demo sign-ins).
 */
const record = async ({ action, actor = null, actorLabel, target, meta, ip }) => {
  try {
    await AuditLog.create({
      action,
      actor: actor?._id ?? null,
      actorLabel: actor?.email ?? actorLabel ?? 'system',
      targetType: target.type,
      target: target.id ?? null,
      targetLabel: target.label ?? '',
      ...(meta && { meta }),
      ip: ip ?? '',
    })
  } catch (err) {
    console.error(`[audit] Could not record ${action}: ${err.message}`)
  }
}

/**
 * The newest entries about one target (at most constant.audit.historyLimit), newest first, in client JSON format.
 * Used in: services/marketingService.js (history).
 */
const history = async (targetType, targetId) =>
  (await AuditLog.find({ targetType, target: targetId }).sort({ createdAt: -1 }).limit(constant.audit.historyLimit)).map((entry) => entry.toJSON())

/**
 * One page of the audit trail, newest first, for admins. Every filter is optional and they combine:
 * `action` (exact, such as 'agent.deleted'), `targetType` (such as 'user'), `actor` and `target` (the text appears in the
 * actor's / target's label, ignoring capitals), `from` / `to` (calendar days, both included, read in the viewer's `tzOffset`).
 * `before` is the `nextCursor` of the previous page (none = the first page). Returns { entries, hasMore, nextCursor } and,
 * on the first page only, `actions` (every action name that has been recorded, for a filter menu).
 * Used in: controllers/systemController.js (auditList, GET /v1/audit/list).
 */
const list = async ({ action, targetType, actor, target, from, to, tzOffset = 0, before, limit = constant.audit.pageSize } = {}) => {
  const filter = {}
  if (action) filter.action = action
  if (targetType) filter.targetType = targetType
  if (actor) filter.actorLabel = containing(actor)
  if (target) filter.targetLabel = containing(target)
  if (from || to) {
    filter.createdAt = {
      ...(from && { $gte: new Date(startOfLocalDay(from, tzOffset)) }),
      ...(to && { $lt: new Date(startOfLocalDay(to, tzOffset) + DAY_MS) }),
    }
  }
  const cursor = before ? decodeCursor(before, ['int', 'id']) : null
  let page = filter
  if (cursor) {
    const at = new Date(cursor[0])
    page = { $and: [filter, { $or: [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: cursor[1] } }] }] }
  }
  const [found, actions] = await Promise.all([
    AuditLog.find(page)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1),
    cursor ? undefined : AuditLog.distinct('action'),
  ])
  const shown = found.slice(0, limit)
  const hasMore = found.length > limit
  return {
    entries: shown.map((entry) => entry.toJSON()),
    hasMore,
    nextCursor: hasMore ? encodeCursor([shown.at(-1).createdAt.getTime(), shown.at(-1).id]) : null,
    ...(actions && { actions: actions.sort() }),
  }
}

/**
 * Deletes the entries older than `days` (default AUDIT_RETENTION_DAYS; 0 keeps everything and does nothing), `batchSize` at a
 * time so a large backlog never holds the database. When something was deleted, one 'audit.pruned' entry (actor 'system')
 * says how many and how old, so the deletion itself stays in the trail. Returns how many were deleted.
 * Used in: this file (startAuditPrune) and tests/auditTrail.test.js.
 */
const prune = async ({ days = env.auditRetentionDays, now = new Date(), batchSize = constant.audit.pruneBatchSize } = {}) => {
  if (!days) return 0
  const cutoff = new Date(now.getTime() - days * DAY_MS)
  let deleted = 0
  for (;;) {
    const old = await AuditLog.find({ createdAt: { $lt: cutoff } })
      .sort({ createdAt: 1 })
      .limit(batchSize)
      .select('_id')
      .lean()
    if (!old.length) break
    const result = await AuditLog.deleteMany({ _id: { $in: old.map((entry) => entry._id) } })
    deleted += result.deletedCount
    if (old.length < batchSize) break
  }
  if (deleted) {
    await record({ action: 'audit.pruned', actorLabel: 'system', target: { type: 'audit', label: 'audit log' }, meta: { deleted, olderThanDays: days } })
  }
  return deleted
}

// The running timer, so startAuditPrune only starts one. Used in: this file (startAuditPrune).
let timer = null

/**
 * Applies the retention rule once now and then every constant.audit.pruneEverySeconds. A pass that is still running is not
 * started twice, and an error is logged without stopping the timer. Does nothing when retention is off (0 days). The timer
 * does not keep the process alive on shutdown. Like the other timers it assumes ONE API process.
 * Used in: app.js (startup, after the database connects).
 */
const startAuditPrune = () => {
  if (timer || !env.auditRetentionDays) return
  let running = false
  const pass = async () => {
    if (running) return
    running = true
    try {
      const deleted = await prune()
      if (deleted) console.log(`[audit] Deleted ${deleted} entr${deleted === 1 ? 'y' : 'ies'} older than ${env.auditRetentionDays} days.`)
    } catch (err) {
      console.error(`[audit] Could not delete old entries: ${err.message}`)
    } finally {
      running = false
    }
  }
  pass()
  timer = setInterval(pass, constant.audit.pruneEverySeconds * 1000)
  timer.unref()
}

export const auditService = { record, history, list, prune, startAuditPrune }
