// AdSet model ("adsets" collection): one send inside a campaign. It holds who gets the email (audience), what it says
// (subject + body, which may use {{contact_name}} and {{contact_first_name}}), when it goes out and the delivery result.
// Imported by services/campaignService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

const { adSetStatus } = constant.campaign

/**
 * Schema for one ad set.
 * Used in: this file (AdSet model below).
 */
const AdSetSchema = new mongoose.Schema(
  {
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: 'Campaign', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: constant.campaign.nameMaxLength },
    // Contacts with an email address that carry any of the labels and/or belong to the company; empty = everyone.
    audience: {
      labels: { type: [String], default: [] },
      company: { type: String, trim: true, default: '' },
    },
    subject: { type: String, required: true, trim: true, maxlength: constant.campaign.subjectMaxLength },
    body: { type: String, required: true, trim: true, maxlength: constant.campaign.bodyMaxLength },
    status: { type: String, enum: Object.values(adSetStatus), default: adSetStatus.draft, index: true },
    // When a scheduled ad set goes out; null for drafts and for ad sets sent right away.
    scheduledAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    // When the recipient list (CampaignDelivery rows) was written; a resumed send keeps that list.
    recipientsListedAt: { type: Date, default: null },
    // Delivery result, updated while the ad set is running.
    stats: {
      total: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
)

AdSetSchema.plugin(toClient)
// Lets the scheduler find due ad sets quickly.
AdSetSchema.index({ status: 1, scheduledAt: 1 })

// Used in: services/campaignService.js.
const AdSet = mongoose.model('AdSet', AdSetSchema)

export default AdSet
