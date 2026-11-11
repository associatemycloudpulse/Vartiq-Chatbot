// Campaign and ad-set endpoints (admin only), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { campaignController } from '../../controllers/campaignController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { heavyLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant
const manage = authorize(permission.campaignManage)

const campaignRouter = express.Router()

campaignRouter
  .get('/campaigns/list', manage, campaignController.list)
  // Reports: every campaign's numbers, and one campaign in detail ({ id }).
  .get('/campaigns/report', manage, campaignController.report)
  .post('/campaigns/report/detail', manage, yupValidator(validation.campaignId), campaignController.reportDetail)
  // Public hooks the emails call: the open picture and the tracked links (each token is signed and names one delivery).
  .get('/track/open/:token.gif', campaignController.trackOpen)
  .get('/track/click/:token', campaignController.trackClick)
  .post('/campaigns/detail', manage, yupValidator(validation.campaignId), campaignController.detail)
  .post('/campaigns/save', manage, yupValidator(validation.saveCampaign), idempotent('campaign-save'), preventDuplicateSubmit, campaignController.save)
  .post('/campaigns/delete', manage, yupValidator(validation.campaignId), preventDuplicateSubmit, campaignController.remove)
  // Bulk upload (Excel / CSV, one row per ad set): the preview check, then the import. The import only creates draft ad sets.
  .post('/campaigns/import/check', manage, yupValidator(validation.checkCampaignImport), campaignController.checkImport)
  .post('/campaigns/import', manage, yupValidator(validation.importCampaigns), idempotent('campaign-import'), preventDuplicateSubmit, campaignController.importMany)
  .post('/ad-sets/audience', manage, yupValidator(validation.adSetAudience), campaignController.audience)
  .post('/ad-sets/save', manage, yupValidator(validation.saveAdSet), idempotent('ad-set-save'), preventDuplicateSubmit, campaignController.saveAdSet)
  .post('/ad-sets/delete', manage, yupValidator(validation.adSetId), preventDuplicateSubmit, campaignController.removeAdSet)
  .post('/ad-sets/launch', manage, heavyLimiter, yupValidator(validation.adSetId), idempotent('ad-set-launch'), preventDuplicateSubmit, campaignController.launch)
  // Sending progress of a launched ad set ({ id }): status and total / sent / failed / pending.
  .post('/ad-sets/progress', manage, yupValidator(validation.adSetId), campaignController.progress)
  .post('/ad-sets/cancel', manage, yupValidator(validation.adSetId), preventDuplicateSubmit, campaignController.cancel)

export default campaignRouter
