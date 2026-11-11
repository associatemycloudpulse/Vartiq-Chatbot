// HTTP handlers for the customer (approved demo) dashboard: read-only sample data, see services/customerDemoService.js.
// Imported by routes/customer/customerRouter.js.
import { StatusCodes } from 'http-status-codes'
import { customerDemoService } from '../services/customerDemoService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Customer dashboard handlers. Used in: routes/customer/customerRouter.js.
 */
export const customerController = {
  overview: async (req, res) => sendResponse(res, StatusCodes.OK, customerDemoService.overview(req.user), req.__('common.fetched')),
  inbox: async (req, res) => sendResponse(res, StatusCodes.OK, customerDemoService.inbox(), req.__('common.fetched')),
  thread: async (req, res) => sendResponse(res, StatusCodes.OK, customerDemoService.thread(req.params.id), req.__('common.fetched')),
  insights: async (req, res) => sendResponse(res, StatusCodes.OK, customerDemoService.insights(), req.__('common.fetched')),
}
