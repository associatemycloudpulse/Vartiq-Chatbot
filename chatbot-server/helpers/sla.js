// SLA policy (Settings → General): the first reply and the resolution must come within a number of minutes of the
// conversation starting. The policy is kept in memory (like the workspace language) so the inbox list and the overview
// can use it without a database read; workspaceService loads it at startup and whenever it is saved.
// Imported by services/workspaceService.js and services/conversationService.js.
import constant from './constant.js'

const DISABLED = Object.freeze({
  enabled: false,
  firstResponseMinutes: constant.sla.defaultFirstResponseMinutes,
  resolutionMinutes: constant.sla.defaultResolutionMinutes,
})

// Used in: this file (setSlaPolicy, getSlaPolicy).
let policy = DISABLED

/**
 * Remembers the saved SLA policy ({ enabled, firstResponseMinutes, resolutionMinutes }); anything missing is disabled.
 * Used in: services/workspaceService.js (load, update, get).
 */
export const setSlaPolicy = (saved) => {
  policy = saved ? { enabled: Boolean(saved.enabled), firstResponseMinutes: saved.firstResponseMinutes, resolutionMinutes: saved.resolutionMinutes } : DISABLED
}

/**
 * The current SLA policy as a plain object. Used in: this file (slaBreachedClause) and services/conversationService.js (overview).
 */
export const getSlaPolicy = () => ({ ...policy })

/**
 * MongoDB clause for the conversations that are late right now: still open or pending (a snoozed or resolved one is
 * not chased), and either no public reply within the first-response target (or the reply came late) or not resolved
 * within the resolution target. Returns null while the SLA is off.
 * Used in: services/conversationService.js (list filter `sla=breached`, overview count).
 */
export const slaBreachedClause = (now = new Date()) => {
  if (!policy.enabled) return null
  const firstMs = policy.firstResponseMinutes * 60 * 1000
  const resolveMs = policy.resolutionMinutes * 60 * 1000
  const { open, pending } = constant.conversationStatus
  return {
    status: { $in: [open, pending] },
    $or: [
      { firstReplyAt: null, createdAt: { $lt: new Date(now.getTime() - firstMs) } },
      { $expr: { $gt: ['$firstReplyAt', { $add: ['$createdAt', firstMs] }] } },
      { createdAt: { $lt: new Date(now.getTime() - resolveMs) } },
    ],
  }
}
