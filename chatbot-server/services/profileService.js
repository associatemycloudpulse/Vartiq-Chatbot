// Profile business logic for the signed-in user (User model).
// Imported by controllers/profileController.js.
import { StatusCodes } from 'http-status-codes'
import { isValidPhoneNumber } from 'libphonenumber-js'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import User from '../models/user.model.js'
import { broadcastTeamPresence } from '../socket/index.js'
import { auditService } from './auditService.js'
import { sessionService } from './sessionService.js'

/**
 * Profile service methods. Used in: controllers/profileController.js.
 */
export const profileService = {
  /**
   * Returns the public profile fields of the given user.
   * Used in: controllers/profileController.js (getProfile, GET /v1/profile).
   */
  getProfile: (user) => user.toSession(),

  /**
   * Changes the password after checking the current one (400 'profile.password_wrong' otherwise; a 400, not a 401, so the
   * dashboard does not sign the user out) and that the new one differs (400 'profile.password_same'). Every other
   * session of the account stops working (the tokens older than the change are refused, see middleware/verifyToken.js);
   * the caller gets a fresh session, so this browser stays signed in.
   * Used in: controllers/profileController.js (changePassword, POST /v1/profile/change-password).
   */
  changePassword: async (user, { currentPassword, newPassword }, { ip, userAgent } = {}) => {
    const account = await User.findById(user._id).select('+password')
    const target = { type: 'user', id: user._id, label: user.email }
    if (!account || !(await account.comparePassword(currentPassword))) {
      // A wrong current password on a signed-in session can mean a stolen session, so it is worth a line.
      await auditService.record({ action: 'auth.password_change_failed', actor: user, target, meta: { reason: 'wrong_current_password' }, ip })
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'profile.password_wrong')
    }
    if (currentPassword === newPassword) throw helper.httpError(StatusCodes.BAD_REQUEST, 'profile.password_same')
    account.password = newPassword
    await account.save()
    await auditService.record({ action: 'auth.password_changed', actor: user, target, ip })
    return { ...(await sessionService.issueTokens(account, { ip, userAgent })), user: account.toSession() }
  },

  /**
   * Turns two-step sign-in on or off for the signed-in user; the password confirms it (400 'profile.password_wrong' otherwise).
   * A superadmin cannot turn it off (400). Used in: controllers/profileController.js (updateMfa, PUT /v1/profile/mfa).
   */
  updateMfa: async (user, { enabled, password }, { ip } = {}) => {
    const account = await User.findById(user._id).select('+password')
    if (!account || !(await account.comparePassword(password))) throw helper.httpError(StatusCodes.BAD_REQUEST, 'profile.password_wrong')
    if (!enabled && account.role === constant.role.superAdmin) throw helper.httpError(StatusCodes.BAD_REQUEST, 'auth.mfa_required_superadmin')
    account.mfaEnabled = enabled
    await account.save()
    await auditService.record({ action: enabled ? 'auth.mfa_enabled' : 'auth.mfa_disabled', actor: user, target: { type: 'user', id: user._id, label: user.email }, ip })
    return account.toSession()
  },

  /**
   * Saves the reply signature (with its on/off switch) and the notification-sound choices of the user.
   * Used in: controllers/profileController.js (updatePreferences, PUT /v1/profile/preferences).
   */
  updatePreferences: async (user, { messageSignature, signatureEnabled, notificationSound }) => {
    user.messageSignature = messageSignature
    user.signatureEnabled = signatureEnabled
    user.notificationSound = notificationSound
    await user.save()
    return user.toSession()
  },

  /**
   * Saves the availability the agent chose (online / busy / offline) and tells every signed-in teammate's dashboard at
   * once (the team presence snapshot, socket/index.js).
   * Used in: controllers/profileController.js (updateAvailability, PUT /v1/profile/availability).
   */
  updateAvailability: async (user, { availability }) => {
    user.availability = availability
    await user.save()
    await broadcastTeamPresence({ immediate: true })
    return user.toSession()
  },

  /**
   * Stores the profile picture (a validated image data URL) or removes it when avatar is ''.
   * Used in: controllers/profileController.js (updateAvatar, PUT /v1/profile/avatar).
   */
  updateAvatar: async (user, { avatar }) => {
    user.avatar = avatar
    await user.save()
    return user.toSession()
  },

  /**
   * Updates name/email/phone after checking the new email is not used by another user. Only an admin can change the
   * workspace name; for an agent the `workspace` value is ignored.
   * Used in: controllers/profileController.js (updateProfile, PUT /v1/profile/update).
   */
  updateProfile: async (user, { name, email, workspace, phone }) => {
    if (phone && phone !== user.phone && !isValidPhoneNumber(phone)) throw helper.httpError(StatusCodes.BAD_REQUEST, 'contact.phone_invalid')
    if (email !== user.email && (await User.exists({ email, _id: { $ne: user._id } }))) {
      throw helper.httpError(StatusCodes.CONFLICT, 'auth.email_exist')
    }
    user.name = name
    user.email = email
    if (phone && phone !== user.phone && (await User.phoneTaken(phone, user._id))) throw helper.httpError(StatusCodes.CONFLICT, 'auth.phone_exist')
    if (phone !== undefined) user.phone = phone
    if (workspace && [constant.role.admin, constant.role.superAdmin].includes(user.role)) user.workspace = workspace
    await user.save()
    return user.toSession()
  },
}
