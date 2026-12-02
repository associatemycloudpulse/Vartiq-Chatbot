// Auth business logic (accounts, login, password reset) working on the User model.
// Imported by controllers/authController.js.
import bcrypt from 'bcryptjs'
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import { env } from '../config/env.js'
import User from '../models/user.model.js'
import { jobId } from '../queues/queue.js'
import { auditService } from './auditService.js'
import { deliverEmail } from './mailService.js'
import { mfaService, needsMfa } from './mfaService.js'
import { sessionService } from './sessionService.js'

// A bcrypt hash of nothing in particular, compared against when the email has no account (see authenticate).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', constant.passwordSaltRounds)

/**
 * Builds the login response: a new JWT plus the safe public user fields. An agent's token is tied to a session row (services/sessionService.js).
 * Used in: this file (authenticate).
 */
const createSession = async (user, context) => ({ ...(await sessionService.issueTokens(user, context)), user: user.toSession() })

/**
 * Checks email + password and active status, then allows the account only when its role is in `allowedRoles`. A demo
 * account must also be inside its access period.
 * The audit trail gets: a wrong password for an existing account
 * ('auth.login_failed'), a refused sign-in of an existing account ('auth.login_denied': inactive, role), and every
 * demo sign-in, allowed or refused. Successful staff sign-ins are not recorded (too many, and not an action to review).
 * Used in: this file (adminLogin).
 */
const authenticate = async ({ email, password }, allowedRoles, deniedKey, { ip, userAgent } = {}) => {
  const user = await User.findOne({ email }).select('+password')
  // No account: still run one bcrypt comparison, so a wrong email and a wrong password take the same time and the response
  // time cannot be used to find out which emails exist.
  if (!user) await bcrypt.compare(String(password), DUMMY_HASH)
  // Only an email that has an account is recorded: an address nobody owns would put text the caller chose into the log.
  const note = (action, meta) =>
    auditService.record({ action, actorLabel: user.email, target: { type: 'user', id: user._id, label: user.email }, meta, ip })
  if (!user || !(await user.comparePassword(password))) {
    if (user) await note('auth.login_failed', { reason: 'wrong_password' })
    throw helper.httpError(StatusCodes.UNAUTHORIZED, 'auth.invalid_credentials')
  }
  const denied = user.role === constant.role.demo ? 'demo_account.login_denied' : 'auth.login_denied'
  if (user.status !== constant.userStatus.active) {
    await note(denied, { reason: 'inactive' })
    throw helper.httpError(StatusCodes.FORBIDDEN, 'auth.account_inactive')
  }
  if (user.isDemoExpired()) {
    await note(denied, { reason: 'expired' })
    throw helper.httpError(StatusCodes.FORBIDDEN, 'auth.demo_expired')
  }
  if (!allowedRoles.includes(user.role)) {
    await note(denied, { reason: 'role' })
    throw helper.httpError(StatusCodes.FORBIDDEN, deniedKey)
  }

  // Superadmins always, admins and agents who turned it on: a code is emailed and the session starts only after it is entered.
  if (needsMfa(user)) return mfaService.begin(user)

  user.lastLoginAt = new Date()
  await user.save()
  if (user.role === constant.role.demo) await note('demo_account.login')
  return createSession(user, { ip, userAgent })
}

/**
 * Auth service methods. Used in: controllers/authController.js.
 */
export const authService = {
  /**
   * Dashboard sign-in for staff: admins and invited agents. Approved demo accounts use customerLogin instead.
   * Used in: controllers/authController.js (adminLogin, POST /v1/auth/admin/login).
   */
  adminLogin: (body, context) => authenticate(body, constant.staffRoles, 'auth.admin_only', context),

  /**
   * Second step of a sign-in: checks the emailed code and starts the session. Used in: controllers/authController.js (mfaVerify).
   */
  mfaVerify: async (body, { ip, userAgent } = {}) => {
    const user = await mfaService.verify(body, { ip })
    user.lastLoginAt = new Date()
    await user.save()
    return createSession(user, { ip, userAgent })
  },

  /**
   * Sends the sign-in code again. Used in: controllers/authController.js (mfaResend).
   */
  mfaResend: (body) => mfaService.resend(body),

  /**
   * The agent's own sign-in: only an active agent gets in (an admin or demo account is refused with 403 'auth.agent_only').
   * Used in: controllers/authController.js (agentLogin, POST /v1/auth/agent/login).
   */
  agentLogin: (body, context) => authenticate(body, [constant.role.agent], 'auth.agent_only', context),

  /**
   * Customer sign-in: approved demo accounts only. Admins and agents are refused here (403 'auth.customer_only') just as demo accounts
   * are refused at the admin / agent sign-in, so each role has its own door.
   * Used in: controllers/authController.js (customerLogin, POST /v1/auth/customer/login).
   */
  customerLogin: (body, context) => authenticate(body, constant.customerRoles, 'auth.customer_only', context),

  /**
   * Emails a 6-digit verification code and stores its hash. Without email: 503 in production, and a log line with the
   * code in any other environment.
   * Unknown emails get the same reply, and a new code is only sent once per resend window.
   * Used in: controllers/authController.js (forgotPassword, POST /v1/auth/forgot-password).
   */
  forgotPassword: async ({ email }, { ip } = {}) => {
    // In production a code that cannot be emailed is a failure the person must hear about (the answer is the same for every
    // address, so it reveals nothing). Outside production the code is printed in the server log instead.
    if (env.isProduction && !helper.isEmailConfigured()) throw helper.httpError(StatusCodes.SERVICE_UNAVAILABLE, 'auth.email_not_configured')
    const { length, expiresMinutes, resendSeconds } = constant.resetCode
    const result = { email, expiresMinutes, resendSeconds }

    const user = await User.findOne({ email }).select('+resetCode +resetCodeExpires +resetCodeSentAt')
    // An invited agent who has not verified yet has no password to reset: they use the link in their invitation.
    if (!user || user.status === constant.userStatus.pendingVerification) return result
    // Within the resend window an unexpired code is still in the inbox, so skip sending another one.
    const hasActiveCode = user.resetCode && user.resetCodeExpires > new Date()
    if (hasActiveCode && Date.now() - user.resetCodeSentAt?.getTime() < resendSeconds * 1000) return result

    const code = helper.generateResetCode(length)
    user.resetCode = helper.hashResetCode(user.id, code)
    user.resetCodeExpires = new Date(Date.now() + expiresMinutes * 60 * 1000)
    user.resetCodeAttempts = 0
    user.resetCodeSentAt = new Date()
    await user.save()
    await auditService.record({ action: 'auth.password_reset_requested', actorLabel: 'visitor', target: { type: 'user', id: user._id, label: user.email }, ip })

    if (!helper.isEmailConfigured()) {
      console.log(`[auth] Email not configured. Password reset code for ${user.email}: ${code}`)
      return result
    }
    // Queued when Redis is on (sent by a worker, with retries); otherwise sent now, and a failure is reported below.
    try {
      await deliverEmail(
        {
          to: user.email,
          subject: `${code} is your Vartiq verification code`,
          heading: 'Reset your password',
          content: `<p>Hi ${helper.escapeHtml(user.name)},</p>
            <p>Use this verification code to reset your password:</p>
            <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:10px;color:#5b3ce8">${code}</p>
            <p>It expires in ${expiresMinutes} minutes. Never share this code with anyone.</p>
            <p>If you did not ask to reset your password, you can ignore this email.</p>`,
        },
        { jobId: jobId('reset', user.id, user.resetCodeSentAt.getTime()) },
      )
    } catch (err) {
      console.error(`[auth] Could not email the reset code to ${user.email}: ${err.message}`)
      user.resetCodeSentAt = undefined
      await user.save()
      throw helper.httpError(StatusCodes.BAD_GATEWAY, 'auth.email_send_failed')
    }
    return result
  },

  /**
   * Checks the emailed code: it must exist, be unexpired and match. Wrong codes count as attempts and
   * the code is cleared after too many. Returns the user (with reset fields selected) when it matches.
   * Used in: this file (verifyResetCode, resetPassword).
   */
  checkResetCode: async ({ email, code }, { ip } = {}) => {
    const user = await User.findOne({ email }).select('+resetCode +resetCodeExpires +resetCodeAttempts')
    // Choosing a first password goes through the invitation link, after both verifications (services/invitationService.js).
    if (user?.status === constant.userStatus.pendingVerification) throw helper.httpError(StatusCodes.FORBIDDEN, 'invitation.use_link')
    if (!user?.resetCode || user.resetCodeExpires <= new Date()) {
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'auth.reset_code_expired')
    }
    if (helper.isResetCodeMatch(user.id, code, user.resetCode)) return user

    user.resetCodeAttempts += 1
    const locked = user.resetCodeAttempts >= constant.resetCode.maxAttempts
    if (locked) {
      user.resetCode = undefined
      user.resetCodeExpires = undefined
    }
    await user.save()
    if (locked) await auditService.record({ action: 'auth.reset_code_locked', actorLabel: 'visitor', target: { type: 'user', id: user._id, label: user.email }, ip })
    throw helper.httpError(StatusCodes.BAD_REQUEST, locked ? 'auth.reset_code_locked' : 'auth.reset_code_invalid')
  },

  /**
   * Confirms the code is right without using it up, so the app can move on to the new-password step.
   * Used in: controllers/authController.js (verifyResetCode, POST /v1/auth/verify-reset-code).
   */
  verifyResetCode: async (body, context) => {
    await authService.checkResetCode(body, context)
    return { email: body.email }
  },

  /**
   * Checks the code again, sets the new password and clears the code so it cannot be reused.
   * Used in: controllers/authController.js (resetPassword, POST /v1/auth/reset-password).
   */
  resetPassword: async ({ email, code, password }, { ip } = {}) => {
    const user = await authService.checkResetCode({ email, code }, { ip })
    user.password = password
    user.resetCode = undefined
    user.resetCodeExpires = undefined
    user.resetCodeAttempts = 0
    user.resetCodeSentAt = undefined
    await user.save()
    // The code was the proof of who this is, so the account is the actor. Older sessions stop working (passwordChangedAt).
    await auditService.record({ action: 'auth.password_reset', actorLabel: user.email, target: { type: 'user', id: user._id, label: user.email }, ip })
    return {}
  },
}
