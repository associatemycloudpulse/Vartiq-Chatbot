// HTTP handlers for the public invitation endpoints (an invited agent verifies their email / mobile number and sets a password).
// They call services/invitationService.js. Imported by routes/invitation/invitationRouter.js.
import { StatusCodes } from 'http-status-codes'
import { invitationService } from '../services/invitationService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Invitation route handlers. Used in: routes/invitation/invitationRouter.js.
 */
export const invitationController = {
  /**
   * Used in: routes/invitation/invitationRouter.js (POST /v1/invitations/status).
   */
  status: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await invitationService.status(req.body.token), req.__('common.fetched'))
  },

  /**
   * Used in: routes/invitation/invitationRouter.js (POST /v1/invitations/send-code).
   */
  sendCode: async (req, res) => {
    const result = await invitationService.sendCode(req.body.token, req.body.channel, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('otp.sent'))
  },

  /**
   * Used in: routes/invitation/invitationRouter.js (POST /v1/invitations/verify).
   */
  verify: async (req, res) => {
    const result = await invitationService.verify(req.body.token, req.body.channel, req.body.code, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('otp.verified'))
  },

  /**
   * Used in: routes/invitation/invitationRouter.js (POST /v1/invitations/set-password).
   */
  setPassword: async (req, res) => {
    const result = await invitationService.setPassword(req.body.token, req.body.password, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('invitation.password_set'))
  },
}
