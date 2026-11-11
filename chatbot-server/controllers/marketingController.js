// HTTP handlers for public marketing endpoints; they call services/marketingService.js.
// Imported by routes/marketing/marketingRouter.js.
import { StatusCodes } from 'http-status-codes'
import { marketingService } from '../services/marketingService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Marketing route handlers. Used in: routes/marketing/marketingRouter.js.
 */
export const marketingController = {
  /**
   * Saves a demo-request form (a repeat is quietly ignored) and replies 201 with { received: true }, the same for every case.
   * Used in: routes/marketing/marketingRouter.js (POST /v1/marketing/demo-request).
   */
  createDemoRequest: async (req, res) => {
    const result = await marketingService.createDemoRequest(req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.CREATED, result, req.__('marketing.demo_requested'))
  },

  /** One page of demo requests. Used in: routes/marketing/marketingRouter.js (GET /v1/demo-requests/list). */
  listDemoRequests: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.listDemoRequests(req.validated), req.__('common.fetched'))
  },

  /** Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/status). */
  setDemoRequestStatus: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.setDemoRequestStatus(req.user, req.body, { ip: req.ip }), req.__('marketing.demo_updated'))
  },

  /** Approves a request: creates the demo account and emails its setup code. Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/approve). */
  approveDemoRequest: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.approveDemoRequest(req.user, req.body, { ip: req.ip }), req.__('marketing.demo_approved'))
  },

  /** Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/reject). */
  rejectDemoRequest: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.rejectDemoRequest(req.user, req.body, { ip: req.ip }), req.__('marketing.demo_rejected'))
  },

  /** Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/revoke). */
  revokeDemoRequest: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.revokeDemoRequest(req.user, req.body, { ip: req.ip }), req.__('marketing.demo_revoked'))
  },

  /** Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/history). */
  history: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.history(req.body), req.__('common.fetched'))
  },

  /** Used in: routes/marketing/marketingRouter.js (POST /v1/demo-requests/delete). */
  removeDemoRequest: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await marketingService.removeDemoRequest(req.user, req.body, { ip: req.ip }), req.__('marketing.demo_deleted'))
  },
}
