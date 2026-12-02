// Profile endpoints for the signed-in dashboard user (admin or agent), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { profileController } from '../../controllers/profileController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { authLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import { loadAvatar } from '../../middleware/verifyToken.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const profileRouter = express.Router()

profileRouter
  // Every route here returns the profile picture, which verifyToken leaves out, so loadAvatar fetches it after authorize.
  .get('/profile', authorize(permission.profileManage), loadAvatar, profileController.getProfile)
  .post('/profile/change-password', authLimiter, authorize(permission.profileManage), loadAvatar, yupValidator(validation.changePassword), preventDuplicateSubmit, profileController.changePassword)
  // Proving one's own email / mobile number with a one-time code (services/otpService.js); both share the sign-in rate limit.
  .get('/profile/verify', authorize(permission.profileManage), profileController.getVerification)
  .post('/profile/verify/send', authLimiter, authorize(permission.profileManage), yupValidator(validation.otpSend), preventDuplicateSubmit, profileController.sendVerificationCode)
  .post('/profile/verify/confirm', authLimiter, authorize(permission.profileManage), loadAvatar, yupValidator(validation.otpConfirm), profileController.confirmVerificationCode)
  .put('/profile/update', authorize(permission.profileManage), loadAvatar, yupValidator(validation.updateProfile), profileController.updateProfile)
  .put('/profile/mfa', authLimiter, authorize(permission.profileManage), loadAvatar, yupValidator(validation.updateMfa), preventDuplicateSubmit, profileController.updateMfa)
  .put('/profile/preferences', authorize(permission.profileManage), loadAvatar, yupValidator(validation.updatePreferences), profileController.updatePreferences)
  // Inbox staff only (an agent's own online / busy / offline switch); demo accounts have no inbox.
  .put('/profile/availability', authorize(permission.conversationView), loadAvatar, yupValidator(validation.updateAvailability), profileController.updateAvailability)
  .put('/profile/avatar', authorize(permission.profileManage), loadAvatar, yupValidator(validation.updateAvatar), profileController.updateAvatar)

export default profileRouter
