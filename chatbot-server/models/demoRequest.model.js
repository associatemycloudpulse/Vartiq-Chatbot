// DemoRequest model ("demorequests" collection): "book a demo" form submissions from the marketing site.
// Imported by services/marketingService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

/**
 * Schema for a demo request.
 * Used in: this file (DemoRequest model below).
 */
const DemoRequestSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    company: { type: String, required: true, trim: true },
    teamSize: { type: String, trim: true, default: '' },
    message: { type: String, required: true, trim: true },
    // new / contacted = open; approved / rejected = an admin decided; expired = nobody decided in time; revoked = the
    // approved account was withdrawn (constant.demoRequestStatus).
    status: { type: String, enum: constant.demoRequestStatus, default: 'new' },
    // The email while the request is open, empty once it is decided: a unique index on it lets only ONE open request per
    // email exist, even when two submissions arrive at the same moment.
    openKey: { type: String },
    // An undecided request can no longer be approved after this moment (constant.demoRequest.requestExpiryDays).
    expiresAt: { type: Date },
    // The admin who approved / rejected / revoked it, when, and the rejection reason shown only to admins.
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: constant.demoRequest.reasonMaxLength, default: '' },
    // The demo account created on approval.
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

DemoRequestSchema.plugin(toClient, { hidden: ['openKey'] })
// The paged admin list (services/marketingService.js): newest first with `_id` as tie-break, all or one status.
DemoRequestSchema.index({ createdAt: -1, _id: -1 })
DemoRequestSchema.index({ status: 1, createdAt: -1, _id: -1 })
// One open request per email (see `openKey`), and the expiry sweep (open requests past `expiresAt`).
DemoRequestSchema.index({ openKey: 1 }, { unique: true, partialFilterExpression: { openKey: { $type: 'string' } } })
DemoRequestSchema.index({ status: 1, expiresAt: 1 })
DemoRequestSchema.index({ email: 1, status: 1, reviewedAt: -1 })

// Used in: services/marketingService.js (createDemoRequest).
const DemoRequest = mongoose.model('DemoRequest', DemoRequestSchema)

export default DemoRequest
