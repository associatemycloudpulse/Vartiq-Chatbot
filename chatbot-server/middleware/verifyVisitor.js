// Website visitor auth: reads the chat token from the `X-Visitor-Token` header and puts its conversation id on req.
// A separate header is used so it never clashes with an agent's `Authorization` token in the same browser.
// Imported by routes/widget/widgetRouter.js.
import { StatusCodes } from 'http-status-codes'
import helper from '../helpers/helper.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Middleware: rejects with 401 'widget.session_invalid' unless a valid visitor token is sent, else sets `req.conversationId`.
 * Used in: routes/widget/widgetRouter.js (GET /v1/widget/chat, POST /v1/widget/chat/messages).
 */
const verifyVisitor = (req, res, next) => {
  const token = req.headers['x-visitor-token']
  try {
    if (!token) throw new Error('Missing visitor token')
    req.conversationId = helper.readVisitorToken(token)
    next()
  } catch {
    sendResponse(res, StatusCodes.UNAUTHORIZED, null, req.__('widget.session_invalid'))
  }
}

export default verifyVisitor
