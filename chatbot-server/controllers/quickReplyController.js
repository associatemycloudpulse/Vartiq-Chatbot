// HTTP handlers for quick replies; they call services/quickReplyService.js.
// Imported by routes/quickReply/quickReplyRouter.js.
import { StatusCodes } from 'http-status-codes'
import { quickReplyService } from '../services/quickReplyService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Quick reply route handlers. Used in: routes/quickReply/quickReplyRouter.js.
 */
export const quickReplyController = {
  /**
   * Returns every quick reply. Used in: routes/quickReply/quickReplyRouter.js (GET /v1/quick-replies).
   */
  list: async (req, res) => {
    const replies = await quickReplyService.list()
    sendResponse(res, StatusCodes.OK, replies, req.__('common.fetched'))
  },

  /**
   * Creates (201) or updates (200) a quick reply. Used in: routes/quickReply/quickReplyRouter.js (POST /v1/quick-replies/save).
   */
  save: async (req, res) => {
    const reply = await quickReplyService.save(req.user, req.body)
    sendResponse(res, req.body.id ? StatusCodes.OK : StatusCodes.CREATED, reply, req.__('quickReply.saved'))
  },

  /**
   * Deletes a quick reply. Used in: routes/quickReply/quickReplyRouter.js (POST /v1/quick-replies/delete).
   */
  remove: async (req, res) => {
    const result = await quickReplyService.remove(req.body)
    sendResponse(res, StatusCodes.OK, result, req.__('quickReply.deleted'))
  },
}
