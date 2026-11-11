// HTTP handlers for campaigns and ad sets; they call services/campaignService.js.
// Imported by routes/campaign/campaignRouter.js.
import { StatusCodes } from 'http-status-codes'
import { campaignReportService } from '../services/campaignReportService.js'
import { campaignService } from '../services/campaignService.js'
import sendResponse from '../utils/sendResponse.js'

// The smallest transparent GIF, sent for every open-tracking request. Used in: this file (trackOpen).
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

/**
 * Campaign route handlers. Used in: routes/campaign/campaignRouter.js.
 */
export const campaignController = {
  /** Used in: routes/campaign/campaignRouter.js (GET /v1/campaigns/list). */
  list: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.list(), req.__('common.fetched'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/detail). */
  detail: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.detail(req.body), req.__('common.fetched'))
  },

  /** Creates (201) or updates (200) a campaign. Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/save). */
  save: async (req, res) => {
    const campaign = await campaignService.save(req.user, req.body)
    sendResponse(res, req.body.id ? StatusCodes.OK : StatusCodes.CREATED, campaign, req.__('campaign.saved'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/delete). */
  remove: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.remove(req.body), req.__('campaign.deleted'))
  },

  /** Import preview: checks the rows of an uploaded file, saves nothing. Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/import/check). */
  checkImport: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.checkImport(req.body), req.__('campaign.import_checked'))
  },

  /** Imports a part of an uploaded file as campaigns with draft ad sets. Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/import). */
  importMany: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.importCampaigns(req.user, req.body), req.__('campaign.imported'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/audience). */
  audience: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.audience(req.body), req.__('campaign.audience_count'))
  },

  /** Creates (201) or updates (200) an ad set. Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/save). */
  saveAdSet: async (req, res) => {
    const adSet = await campaignService.saveAdSet(req.body)
    sendResponse(res, req.body.id ? StatusCodes.OK : StatusCodes.CREATED, adSet, req.__('campaign.adset_saved'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/delete). */
  removeAdSet: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.removeAdSet(req.body), req.__('campaign.adset_deleted'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/launch). */
  launch: async (req, res) => {
    const result = await campaignService.launch(req.body)
    // 202 when sending started: the emails go out in the background; poll POST /v1/ad-sets/progress for the numbers.
    const status = result.scheduled ? StatusCodes.OK : StatusCodes.ACCEPTED
    sendResponse(res, status, result, req.__(result.scheduled ? 'campaign.scheduled' : 'campaign.launched'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/progress). */
  progress: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.progress(req.body), req.__('common.fetched'))
  },

  /** Used in: routes/campaign/campaignRouter.js (GET /v1/campaigns/report). */
  report: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignReportService.overview(), req.__('common.fetched'))
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/campaigns/report/detail). */
  reportDetail: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignReportService.detail(req.body), req.__('common.fetched'))
  },

  /**
   * Public: the 1x1 picture of a campaign email. Counts an open and always answers with the picture, so a bad token shows nothing
   * odd to the reader. Used in: routes/campaign/campaignRouter.js (GET /v1/track/open/:token.gif).
   */
  trackOpen: async (req, res) => {
    await campaignReportService.recordOpen(req.params.token).catch((err) => console.error(`Open tracking failed: ${err.message}`))
    res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' })
    res.send(PIXEL)
  },

  /**
   * Public: a tracked link of a campaign email. Counts the click and sends the reader on to the address inside the token;
   * a bad token is a plain 404. Used in: routes/campaign/campaignRouter.js (GET /v1/track/click/:token).
   */
  trackClick: async (req, res) => {
    const target = await campaignReportService.recordClick(req.params.token).catch(() => null)
    if (!target) return res.status(StatusCodes.NOT_FOUND).type('text').send('Link not found')
    res.set('Cache-Control', 'no-store')
    return res.redirect(StatusCodes.MOVED_TEMPORARILY, target)
  },

  /** Used in: routes/campaign/campaignRouter.js (POST /v1/ad-sets/cancel). */
  cancel: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await campaignService.cancel(req.body), req.__('campaign.cancelled'))
  },
}
