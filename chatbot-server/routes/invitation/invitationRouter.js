// Public endpoints for an invited agent, mounted under /v1 (routes/index.js). The invitation token in the body is the credential;
// all of them share the sign-in rate limit, and the codes have their own cooldown and attempt limit (services/otpService.js).
// Imported by routes/index.js.
import express from 'express'
import { invitationController } from '../../controllers/invitationController.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { authLimiter } from '../../middleware/rateLimiter.js'
import validation from '../../validations/schemas.js'
import yupValidator from '../../validations/yupValidator.js'

const invitationRouter = express.Router()

invitationRouter
  // POST /v1/invitations/status { token }: who is invited, what is verified, countdowns.
  .post('/invitations/status', authLimiter, yupValidator(validation.invitationStatus), invitationController.status)
  // POST /v1/invitations/send-code { token, channel }: a code to the email or the mobile number (separately).
  .post('/invitations/send-code', authLimiter, yupValidator(validation.invitationSend), invitationController.sendCode)
  // POST /v1/invitations/verify { token, channel, code }: check one channel's code.
  .post('/invitations/verify', authLimiter, yupValidator(validation.invitationVerify), invitationController.verify)
  // POST /v1/invitations/set-password { token, password }: only after both channels are verified.
  .post('/invitations/set-password', authLimiter, yupValidator(validation.invitationSetPassword), preventDuplicateSubmit, invitationController.setPassword)

export default invitationRouter
