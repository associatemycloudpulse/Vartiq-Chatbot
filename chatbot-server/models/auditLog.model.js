// AuditLog model ("auditlogs" collection): an append-only record of sensitive actions (demo requests submitted, approved,
// rejected, revoked, and sign-ins of demo accounts) so it can be shown who did what and when. Rows are never updated.
// Imported by services/auditService.js.
import mongoose from 'mongoose'
import toClient from './plugins/toClient.js'

/**
 * Schema for one audit entry.
 * Used in: this file (AuditLog model below).
 */
const AuditLogSchema = new mongoose.Schema(
  {
    // What happened, as 'subject.verb' (for example 'demo_request.approved').
    action: { type: String, required: true, trim: true, maxlength: 60 },
    // Who did it: the signed-in user, or empty for a visitor or the system (then `actorLabel` says which).
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorLabel: { type: String, trim: true, maxlength: 120, default: '' },
    // What it was done to (for example the demo request) and a short readable label (an email address).
    targetType: { type: String, required: true, trim: true, maxlength: 40 },
    target: { type: mongoose.Schema.Types.ObjectId, default: null },
    targetLabel: { type: String, trim: true, maxlength: 254, default: '' },
    // Small extra facts (a reason, the new account's expiry). Never passwords, codes or tokens.
    meta: { type: mongoose.Schema.Types.Mixed, default: undefined },
    ip: { type: String, trim: true, maxlength: 64, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

AuditLogSchema.plugin(toClient)
// The history of one target (a demo request), newest first.
AuditLogSchema.index({ targetType: 1, target: 1, createdAt: -1 })
// The admin list (services/auditService.js list): the whole trail newest first, with `_id` as the tie-break of its paged sort,
// and the same filtered by action.
AuditLogSchema.index({ createdAt: -1, _id: -1 })
AuditLogSchema.index({ action: 1, createdAt: -1, _id: -1 })

// Used in: services/auditService.js.
const AuditLog = mongoose.model('AuditLog', AuditLogSchema)

export default AuditLog
