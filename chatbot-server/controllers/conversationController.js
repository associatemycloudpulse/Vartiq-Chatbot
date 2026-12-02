// HTTP handlers for the support inbox; they call services/conversationService.js.
// Imported by routes/conversation/conversationRouter.js.
import { StatusCodes } from 'http-status-codes'
import { attachmentService } from '../services/attachmentService.js'
import { conversationService } from '../services/conversationService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Conversation route handlers. Used in: routes/conversation/conversationRouter.js.
 */
export const conversationController = {
  /**
   * One conversation the user may open (404 otherwise), so a notification can open exactly it. Used in: GET /v1/conversations/get.
   */
  get: async (req, res) => {
    const conversation = await conversationService.get(req.user, req.query)
    sendResponse(res, StatusCodes.OK, conversation, req.__('common.fetched'))
  },

  /**
   * Returns the conversations the signed-in user may access (admin: all; agent: assigned to them + unassigned queue).
   * Used in: routes/conversation/conversationRouter.js (GET /v1/conversations/list).
   */
  list: async (req, res) => {
    const page = await conversationService.list(req.user, req.validated)
    sendResponse(res, StatusCodes.OK, page, req.__('common.fetched'))
  },

  /**
   * Returns one page of a conversation's thread (oldest first) and whether older messages remain.
   * Used in: routes/conversation/conversationRouter.js (GET /v1/conversations/messages).
   */
  messages: async (req, res) => {
    const page = await conversationService.messages(req.user, req.validated)
    sendResponse(res, StatusCodes.OK, page, req.__('common.fetched'))
  },

  /**
   * Sends one file of an incoming mail, always with nosniff and a sandbox CSP. It is shown in the page only for pictures and
   * PDF when ?inline=1, otherwise it is a download.
   * Used in: routes/conversation/conversationRouter.js (GET /v1/conversations/attachment).
   */
  attachment: async (req, res) => {
    const file = await attachmentService.read(req.user, req.validated)
    res.set({
      'Content-Type': file.contentType,
      'Content-Length': file.data.length,
      'Content-Disposition': `${file.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'private, no-store',
    })
    res.status(StatusCodes.OK).end(file.data)
  },

  /**
   * Returns the dashboard / sidebar numbers over every conversation the user may access.
   * Used in: routes/conversation/conversationRouter.js (GET /v1/conversations/overview).
   */
  overview: async (req, res) => {
    const overview = await conversationService.overview(req.user)
    sendResponse(res, StatusCodes.OK, overview, req.__('common.fetched'))
  },

  /**
   * Adds an agent reply or private note and returns the new message (201).
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/send-message).
   */
  sendMessage: async (req, res) => {
    const result = await conversationService.sendMessage(req.user, req.body)
    sendResponse(res, StatusCodes.CREATED, result, req.__('conversation.message_sent'))
  },

  /**
   * Sends a reply again that Messenger did not take (delivery 'failed'); returns the message, now 'pending'.
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/retry-message).
   */
  retryMessage: async (req, res) => {
    const result = await conversationService.retryMessage(req.user, req.body)
    sendResponse(res, StatusCodes.OK, result, req.__('conversation.message_retrying'))
  },

  /**
   * Changes a conversation's status (open / pending / resolved).
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/status).
   */
  updateStatus: async (req, res) => {
    const conversation = await conversationService.updateStatus(req.user, req.body)
    sendResponse(res, StatusCodes.OK, conversation, req.__('conversation.status_updated'))
  },

  /**
   * Snoozes a conversation until a time: it leaves the open list and comes back then (or when the customer writes).
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/snooze).
   */
  snooze: async (req, res) => {
    const conversation = await conversationService.snooze(req.user, req.body)
    sendResponse(res, StatusCodes.OK, conversation, req.__('conversation.snoozed'))
  },

  /**
   * Replaces the conversation's tags.
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/labels).
   */
  setLabels: async (req, res) => {
    const conversation = await conversationService.setLabels(req.user, req.body)
    sendResponse(res, StatusCodes.OK, conversation, req.__('conversation.labels_updated'))
  },

  /**
   * Sets the conversation's urgency.
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/priority).
   */
  setPriority: async (req, res) => {
    const conversation = await conversationService.setPriority(req.user, req.body)
    sendResponse(res, StatusCodes.OK, conversation, req.__('conversation.priority_updated'))
  },

  /**
   * Assigns the conversation to the chosen teammate.
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/assign).
   */
  assign: async (req, res) => {
    const conversation = await conversationService.assign(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, conversation, req.__('conversation.assigned'))
  },

  /**
   * Marks the conversation as read (unread = 0).
   * Used in: routes/conversation/conversationRouter.js (POST /v1/conversations/read).
   */
  markRead: async (req, res) => {
    const conversation = await conversationService.markRead(req.user, req.body)
    sendResponse(res, StatusCodes.OK, conversation, req.__('conversation.marked_read'))
  },
}
