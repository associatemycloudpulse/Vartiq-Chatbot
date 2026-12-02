// HTTP handlers for the signed-in user's profile; they call services/profileService.js.
// Imported by routes/profile/profileRouter.js.
import { StatusCodes } from 'http-status-codes'
import { setSessionCookies, tokensForBody } from '../helpers/authCookie.js'
import { otpService } from '../services/otpService.js'
import { profileService } from '../services/profileService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Profile route handlers. Used in: routes/profile/profileRouter.js.
 */
export const profileController = {
  /**
   * Returns the signed-in user's profile (req.user set by verifyToken).
   * Used in: routes/profile/profileRouter.js (GET /v1/profile).
   */
  getProfile: async (req, res) => {
    sendResponse(res, StatusCodes.OK, profileService.getProfile(req.user), req.__('common.fetched'))
  },

  /**
   * Changes the signed-in user's password and signs this browser in again with a fresh cookie.
   * Used in: routes/profile/profileRouter.js (POST /v1/profile/change-password).
   */
  changePassword: async (req, res) => {
    const { user, ...tokens } = await profileService.changePassword(req.user, req.body, { ip: req.ip, userAgent: req.get('user-agent') })
    setSessionCookies(res, tokens)
    sendResponse(res, StatusCodes.OK, { user, ...tokensForBody(tokens) }, req.__('profile.password_changed'))
  },

  /**
   * Per-channel verification state (masked email / mobile, verified, resend and expiry countdowns).
   * Used in: routes/profile/profileRouter.js (GET /v1/profile/verify).
   */
  getVerification: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await otpService.status(req.user), req.__('common.fetched'))
  },

  /**
   * Sends a one-time code to the signed-in user's own email or mobile number ({ channel }).
   * Used in: routes/profile/profileRouter.js (POST /v1/profile/verify/send).
   */
  sendVerificationCode: async (req, res) => {
    const result = await otpService.issue(req.user, req.body.channel, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, result, req.__('otp.sent'))
  },

  /**
   * Checks the code ({ channel, code }) and marks the email / mobile number verified.
   * Used in: routes/profile/profileRouter.js (POST /v1/profile/verify/confirm).
   */
  confirmVerificationCode: async (req, res) => {
    const result = await otpService.verify(req.user, req.body.channel, req.body.code, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, { ...result, user: req.user.toSession() }, req.__('otp.verified'))
  },

  /**
   * Turns two-step sign-in on or off. Used in: routes/profile/profileRouter.js (PUT /v1/profile/mfa).
   */
  updateMfa: async (req, res) => {
    const user = await profileService.updateMfa(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, user, req.__('auth.mfa_updated'))
  },

  /**
   * Saves the signed-in user's reply signature and notification-sound choices.
   * Used in: routes/profile/profileRouter.js (PUT /v1/profile/preferences).
   */
  updatePreferences: async (req, res) => {
    const profile = await profileService.updatePreferences(req.user, req.body)
    sendResponse(res, StatusCodes.OK, profile, req.__('profile.preferences_saved'))
  },

  /**
   * Saves the signed-in agent's availability (online / busy / offline).
   * Used in: routes/profile/profileRouter.js (PUT /v1/profile/availability).
   */
  updateAvailability: async (req, res) => {
    const profile = await profileService.updateAvailability(req.user, req.body)
    sendResponse(res, StatusCodes.OK, profile, req.__('profile.availability_saved'))
  },

  /**
   * Sets or removes the signed-in user's profile picture.
   * Used in: routes/profile/profileRouter.js (PUT /v1/profile/avatar).
   */
  updateAvatar: async (req, res) => {
    const profile = await profileService.updateAvatar(req.user, req.body)
    sendResponse(res, StatusCodes.OK, profile, req.__('profile.avatar_saved'))
  },

  /**
   * Updates the signed-in user's name, email and (admins only) workspace.
   * Used in: routes/profile/profileRouter.js (PUT /v1/profile/update).
   */
  updateProfile: async (req, res) => {
    const profile = await profileService.updateProfile(req.user, req.body)
    sendResponse(res, StatusCodes.OK, profile, req.__('profile.updated'))
  },
}
