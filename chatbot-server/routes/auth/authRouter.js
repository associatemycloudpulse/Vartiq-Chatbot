// Auth endpoints (admin / agent login, forgot/reset password, logout) mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { authController } from '../../controllers/authController.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { authLimiter, failedLoginLimiter, refreshLimiter, resetCodeLimiter, resetEmailLimiter } from '../../middleware/rateLimiter.js'
import verifyToken, { loadAvatar } from '../../middleware/verifyToken.js'
import yupValidator from '../../validations/yupValidator.js'

const authRouter = express.Router()

authRouter
  // There is no public sign-up: admins are added directly in the database and agents are invited by an admin.
  // POST /v1/auth/admin/login (public, rate-limited): admin, agent or an approved demo account; replies { user } only: the
  // session is the httpOnly cookie, and the token is never in the JSON.
  .post('/auth/admin/login', authLimiter, yupValidator(validation.login), failedLoginLimiter, authController.adminLogin)
  // POST /v1/auth/agent/login (public, rate-limited): the agent's own door. Only an active agent gets in: an admin or a demo account gets 403,
  // a pending (invited, no password yet) or unknown account gets the same 401 as a wrong password.
  .post('/auth/agent/login', authLimiter, yupValidator(validation.login), failedLoginLimiter, authController.agentLogin)
  // POST /v1/auth/mfa/verify and /mfa/resend (public, rate-limited): the second step of a two-step sign-in (emailed 6-digit code).
  .post('/auth/mfa/verify', authLimiter, yupValidator(validation.mfaVerify), authController.mfaVerify)
  .post('/auth/mfa/resend', authLimiter, yupValidator(validation.mfaResend), preventDuplicateSubmit, authController.mfaResend)
  // POST /v1/auth/refresh (public, rate-limited): exchange the refresh token for a new access token; the refresh token rotates.
  .post('/auth/refresh', refreshLimiter, yupValidator(validation.refresh), authController.refresh)
  // POST /v1/auth/customer/login (public, rate-limited): approved demo (customer) accounts only; admins and agents get 403.
  .post('/auth/customer/login', authLimiter, yupValidator(validation.login), failedLoginLimiter, authController.customerLogin)
  // POST /v1/auth/forgot-password (public, rate-limited per IP and per email): email a 6-digit password-reset code.
  .post(
    '/auth/forgot-password',
    authLimiter,
    yupValidator(validation.forgotPassword),
    resetEmailLimiter,
    preventDuplicateSubmit,
    authController.forgotPassword,
  )
  // POST /v1/auth/verify-reset-code (public, rate-limited per IP and per email): check the emailed code before choosing a new password.
  .post('/auth/verify-reset-code', authLimiter, yupValidator(validation.verifyResetCode), resetCodeLimiter, authController.verifyResetCode)
  // POST /v1/auth/reset-password (public, rate-limited per IP and per email): set a new password using email + code.
  .post(
    '/auth/reset-password',
    authLimiter,
    yupValidator(validation.resetPassword),
    resetCodeLimiter,
    preventDuplicateSubmit,
    authController.resetPassword,
  )
  // POST /v1/auth/logout (auth required): confirm logout; the client discards its token.
  .post('/auth/logout', verifyToken, authController.logout)
  // GET /v1/auth/me (auth required, any role): the signed-in user as the server sees it ({ user }, same shape as
  // login). The dashboard checks its saved role with it, so editing localStorage cannot open admin pages.
  .get('/auth/me', verifyToken, loadAvatar, authController.me)

export default authRouter
