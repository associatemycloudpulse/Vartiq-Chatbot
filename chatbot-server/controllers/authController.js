// HTTP handlers for auth routes; they call services/authService.js and send the JSON reply.
/// Imported by routes/auth/authRouter.js.
import { StatusCodes } from 'http-status-codes'
import { clearAuthCookie, clearRefreshCookie, readRefreshCookie, setSessionCookies, tokensForBody } from '../helpers/authCookie.js'
import helper from '../helpers/helper.js'
import { authService } from '../services/authService.js'
import { sessionService } from '../services/sessionService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * The login reply body: { user }, plus the token when env.tokenInBody (web app on another site than the API, see config/env.js).
 * Used in: this file (adminLogin, customerLogin).
 */
const loginReply = (result) => ({ user: result.user, ...tokensForBody(result) })

/**
 * Auth route handlers. Used in: routes/auth/authRouter.js.
 */
export const authController = {
  /**
   * Signs an admin, agent or approved demo account in: the session token goes into the httpOnly cookie only, the JSON carries { user }.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/admin/login).
   */
  adminLogin: async (req, res) => {
    const result = await authService.adminLogin(req.body, { ip: req.ip, userAgent: req.get('user-agent') })
    if (result.mfaRequired) return sendResponse(res, StatusCodes.OK, result, req.__('auth.mfa_sent'))
    setSessionCookies(res, result)
    return sendResponse(res, StatusCodes.OK, loginReply(result), req.__('auth.login_success'))
  },

  /**
   * Signs an agent in at the agent's own door; same reply shape as adminLogin.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/agent/login).
   */
  agentLogin: async (req, res) => {
    const result = await authService.agentLogin(req.body, { ip: req.ip, userAgent: req.get('user-agent') })
    if (result.mfaRequired) return sendResponse(res, StatusCodes.OK, result, req.__('auth.mfa_sent'))
    setSessionCookies(res, result)
    return sendResponse(res, StatusCodes.OK, loginReply(result), req.__('auth.login_success'))
  },

  /**
   * Signs an approved demo (customer) account in; same reply shape as adminLogin.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/customer/login).
   */
  customerLogin: async (req, res) => {
    const result = await authService.customerLogin(req.body, { ip: req.ip, userAgent: req.get('user-agent') })
    if (result.mfaRequired) return sendResponse(res, StatusCodes.OK, result, req.__('auth.mfa_sent'))
    setSessionCookies(res, result)
    return sendResponse(res, StatusCodes.OK, loginReply(result), req.__('auth.login_success'))
  },

  /**
   * Second step of a two-step sign-in: the emailed code starts the session (cookies as in adminLogin).
   * Used in: routes/auth/authRouter.js (POST /v1/auth/mfa/verify).
   */
  mfaVerify: async (req, res) => {
    const result = await authService.mfaVerify(req.body, { ip: req.ip, userAgent: req.get('user-agent') })
    setSessionCookies(res, result)
    return sendResponse(res, StatusCodes.OK, loginReply(result), req.__('auth.login_success'))
  },

  /**
   * Sends the sign-in code again. Used in: routes/auth/authRouter.js (POST /v1/auth/mfa/resend).
   */
  mfaResend: async (req, res) => sendResponse(res, StatusCodes.OK, await authService.mfaResend(req.body), req.__('auth.mfa_sent')),

  /**
   * Renews an agent's session: the refresh token (httpOnly cookie, or `refreshToken` in the body for a web app on another site) is exchanged for a new
   * access token and a new refresh token, and the old refresh token stops working. Any failure is the same 401 and clears both cookies.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/refresh).
   */
  refresh: async (req, res) => {
    const result = await sessionService.refresh(req.body?.refreshToken || readRefreshCookie(req), { ip: req.ip, userAgent: req.get('user-agent') })
    if (!result) {
      clearAuthCookie(res)
      clearRefreshCookie(res)
      return sendResponse(res, StatusCodes.UNAUTHORIZED, null, req.__('auth.refresh_invalid'))
    }
    setSessionCookies(res, result)
    return sendResponse(res, StatusCodes.OK, { user: result.user.toSession(), ...tokensForBody(result) }, req.__('auth.refreshed'))
  },

  /**
   * Emails a 6-digit verification code (always replies OK so it does not reveal which emails exist).
   * Used in: routes/auth/authRouter.js (POST /v1/auth/forgot-password).
   */
  forgotPassword: async (req, res) => {
    const result = await authService.forgotPassword(req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('auth.reset_code_sent'))
  },

  /**
   * Checks the emailed code before the user picks a new password.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/verify-reset-code).
   */
  verifyResetCode: async (req, res) => {
    const result = await authService.verifyResetCode(req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('auth.reset_code_verified'))
  },

  /**
   * Sets a new password using the email + verification code.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/reset-password).
   */
  resetPassword: async (req, res) => {
    const result = await authService.resetPassword(req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('auth.reset_success'))
  },

  /**
   * Signs out: removes the sign-in cookie and, for an agent, ends the session so the token stops working even if it was copied.
   * Used in: routes/auth/authRouter.js (POST /v1/auth/logout).
   */
  logout: async (req, res) => {
    if (req.sessionId) await sessionService.revoke(req.sessionId)
    clearAuthCookie(res)
    clearRefreshCookie(res)
    sendResponse(res, StatusCodes.OK, {}, req.__('auth.logout_success'))
  },

  /**
   * Returns the signed-in user ({ user }, same fields as the login response; role already canonical from verifyToken).
   * Used in: routes/auth/authRouter.js (GET /v1/auth/me).
   */
  me: async (req, res) => {
    sendResponse(res, StatusCodes.OK, { user: req.user.toSession() }, req.__('common.fetched'))
  },
}
