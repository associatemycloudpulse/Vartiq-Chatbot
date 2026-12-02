// CampaignDelivery model: one row per contact an ad set emails. The list is written once when sending starts, and each
// row is claimed (pending → sending) before its email goes out and marked sent / failed after, so a send that is
// retried, resumed after a restart or run by two workers at once emails each contact at most once.
// Imported by services/campaignService.js.
import mongoose from 'mongoose'

// Life of one row. Used in: this file, services/campaignService.js.
export const deliveryStatus = Object.freeze({ pending: 'pending', sending: 'sending', sent: 'sent', failed: 'failed' })

/**
 * Schema for one delivery.
 * Used in: this file (CampaignDelivery model below).
 */
const CampaignDeliverySchema = new mongoose.Schema(
  {
    adSet: { type: mongoose.Schema.Types.ObjectId, ref: 'AdSet', required: true },
    contact: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true },
    // Name and address when the list was made, so the email matches the audience that was launched.
    name: { type: String, default: '' },
    email: { type: String, required: true },
    status: { type: String, enum: Object.values(deliveryStatus), default: deliveryStatus.pending },
    // Why the email failed (mail server answer, or "interrupted"), for the logs and support.
    error: { type: String, default: '' },
    sentAt: { type: Date, default: null },
    // What the contact did with the email. Opens come from the tracking pixel (so images blocked or prefetched by a mail program
    // skew them), clicks from the tracked links; both keep the first time and a count. unsubscribedAt is set when the contact used
    // the unsubscribe link of this (their most recent) campaign email.
    openedAt: { type: Date, default: null },
    openCount: { type: Number, default: 0 },
    clickedAt: { type: Date, default: null },
    clickCount: { type: Number, default: 0 },
    unsubscribedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

// One row per contact per ad set: writing the list again (a retried job) cannot add anyone twice.
CampaignDeliverySchema.index({ adSet: 1, contact: 1 }, { unique: true })
// Finds the next pending row, and counts rows per status for the progress numbers.
CampaignDeliverySchema.index({ adSet: 1, status: 1, _id: 1 })

// Used in: services/campaignService.js.
const CampaignDelivery = mongoose.model('CampaignDelivery', CampaignDeliverySchema)

export default CampaignDelivery
