// Campaign model ("campaigns" collection): a marketing goal (for example a spring sale) that groups ad sets.
// The audience, message and schedule live on the ad sets (models/adSet.model.js).
// Imported by services/campaignService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

/**
 * Schema for one campaign.
 * Used in: this file (Campaign model below).
 */
const CampaignSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: constant.campaign.nameMaxLength },
    objective: { type: String, required: true, enum: constant.campaign.objective },
    description: { type: String, trim: true, default: '', maxlength: constant.campaign.descriptionMaxLength },
    // Admin who created it.
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

CampaignSchema.plugin(toClient, { hidden: ['createdBy'] })
CampaignSchema.index({ createdAt: -1 })

// Used in: services/campaignService.js.
const Campaign = mongoose.model('Campaign', CampaignSchema)

export default Campaign
