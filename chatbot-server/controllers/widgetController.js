// HTTP handlers for the website live chat widget; they call services/widgetService.js.
// Imported by routes/widget/widgetRouter.js.
import { StatusCodes } from 'http-status-codes'
import { widgetService } from '../services/widgetService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Widget route handlers. Used in: routes/widget/widgetRouter.js.
 */
export const widgetController = {
  /**
   * Starts a chat with the visitor's name, email and first message; replies 201 with { visitorToken, conversation }.
   * Used in: routes/widget/widgetRouter.js (POST /v1/widget/chat/start).
   */
  startChat: async (req, res) => {
    const result = await widgetService.startChat(req.body)
    sendResponse(res, StatusCodes.CREATED, result, req.__('widget.chat_started'))
  },

  /**
   * Returns the visitor's conversation (from the visitor token).
   * Used in: routes/widget/widgetRouter.js (GET /v1/widget/chat).
   */
  getChat: async (req, res) => {
    const conversation = await widgetService.getChat(req.conversationId)
    sendResponse(res, StatusCodes.OK, conversation, req.__('common.fetched'))
  },

  /**
   * Adds a visitor message to their conversation and replies 201 with { message, status }.
   * Used in: routes/widget/widgetRouter.js (POST /v1/widget/chat/messages).
   */
  sendMessage: async (req, res) => {
    const result = await widgetService.sendMessage(req.conversationId, req.body)
    sendResponse(res, StatusCodes.CREATED, result, req.__('conversation.message_sent'))
  },

  /**
   * Saves the visitor's rating of their resolved chat and replies with the updated chat.
   * Used in: routes/widget/widgetRouter.js (POST /v1/widget/chat/rating).
   */
  rate: async (req, res) => {
    const conversation = await widgetService.rate(req.conversationId, req.body)
    sendResponse(res, StatusCodes.OK, conversation, req.__('widget.rating_saved'))
  },
}
