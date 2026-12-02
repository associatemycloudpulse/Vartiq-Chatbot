// Two-step sign-in (MFA) for superadmins, admins and agents: after the password is right, a 6-digit code is emailed and must be entered
// before any session starts. A superadmin always uses it; admins and agents turn it on in their profile (User.mfaEnabled).
// The code is stored as an HMAC (bound to the account and to this purpose), expires, allows a few wrong tries and can be re-sent after a
// short wait. Between the two steps the browser holds only a signed, short-lived `mfaToken` that proves the password step passed; it is
// not a session. Imported by services/authService.js and services/profileService.js.
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import User from '../models/user.model.js'
import { jobId } from '../queues/queue.js'
import { auditService } from './auditService.js'
import { deliverEmail } from './mailService.js'

const { length, expiresMinutes, maxAttempts, resendSeconds, tokenMinutes } = constant.mfa

const hashCode = (userId, code) => helper.hashResetCode(`mfa:${userId}`, code)
const maskEmail = (email) => email.replace(/^(.).*(@.*)$/, '$1***$2')

/**
 * True when this account must pass the second step: a superadmin always, an admin or agent who turned it on. Demo accounts never.
 * Used in: services/authService.js (authenticate).
 */
export const needsMfa = (user) =>
  env.mfaEnabled &&
  (user.role === constant.role.superAdmin || (constant.staffRoles.includes(user.role) && Boolean(user.mfaEnabled)))

/**
 * Emails a new code (unless one was sent within the resend wait) and returns what the sign-in screen needs.
 * Without email: 503 in production, a log line with the code in any other environment.
 * Used in: this file (begin, resend).
 */
const sendCode = async (user, { force = false } = {}) => {
  const reply = { mfaRequired: true, email: maskEmail(user.email), expiresMinutes, resendSeconds }
  const fresh = await User.findById(user.id).select('+mfaCode +mfaCodeExpires +mfaCodeSentAt')
  const active = fresh.mfaCode && fresh.mfaCodeExpires > new Date()
  if (active && Date.now() - fresh.mfaCodeSentAt?.getTime() < resendSeconds * 1000) return reply
  if (env.isProduction && !helper.isEmailConfigured()) throw helper.httpError(StatusCodes.SERVICE_UNAVAILABLE, 'auth.email_not_configured')

  const code = helper.generateResetCode(length)
  fresh.mfaCode = hashCode(fresh.id, code)
  fresh.mfaCodeExpires = new Date(Date.now() + expiresMinutes * 60 * 1000)
  fresh.mfaCodeAttempts = 0
  fresh.mfaCodeSentAt = new Date()
  await fresh.save()
  if (!helper.isEmailConfigured()) {
    console.log(`[auth] Email not configured. Sign-in code for ${fresh.email}: ${code}`)
    return reply
  }
  try {
    await deliverEmail(
      {
        to: fresh.email,
        subject: `${code} is your Vartiq sign-in code`,
        heading: 'Confirm your sign-in',
        content: `<p>Hi ${helper.escapeHtml(fresh.name)},</p>
          <p>Use this code to finish signing in:</p>
          <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:10px;color:#5b3ce8">${code}</p>
          <p>It expires in ${expiresMinutes} minutes. Never share this code with anyone.</p>
          <p>If this was not you, change your password.</p>`,
      },
      { jobId: jobId('mfa', fresh.id, fresh.mfaCodeSentAt.getTime()) },
    )
  } catch (err) {
    console.error(`[auth] Could not email the sign-in code to ${fresh.email}: ${err.message}`)
    fresh.mfaCodeSentAt = undefined
    await fresh.save()
    throw helper.httpError(StatusCodes.BAD_GATEWAY, 'auth.email_send_failed')
  }
  return reply
}

/**
 * The service. Used in: services/authService.js, services/profileService.js.
 */
export const mfaService = {
  /**
   * Starts the second step after a right password: sends the code and returns { mfaRequired, mfaToken, email (masked), ... }.
   * Used in: services/authService.js (authenticate).
   */
  begin: async (user) => {
    const reply = await sendCode(user)
    const mfaToken = jwt.sign({ id: user.id, purpose: 'mfa' }, env.jwtSecret, { expiresIn: `${tokenMinutes}m` })
    return { ...reply, mfaToken }
  },

  /**
   * Sends the code again (only after the resend wait). Used in: services/authService.js (mfaResend).
   */
  resend: async ({ mfaToken }) => {
    const user = await mfaService.userFromToken(mfaToken)
    return sendCode(user)
  },

  /**
   * The account behind a valid mfaToken, or 401. Used in: this file (resend, verify).
   */
  userFromToken: async (mfaToken) => {
    let payload
    try {
      payload = jwt.verify(mfaToken, env.jwtSecret)
    } catch {
      throw helper.httpError(StatusCodes.UNAUTHORIZED, 'auth.mfa_expired')
    }
    const user = payload.purpose === 'mfa' ? await User.findById(payload.id) : null
    if (!user || user.status !== constant.userStatus.active || !needsMfa(user)) throw helper.httpError(StatusCodes.UNAUTHORIZED, 'auth.mfa_expired')
    return user
  },

  /**
   * Checks the typed code and uses it up. Returns the account when it matches; a wrong code counts as an attempt and the code is
   * cleared after too many. Used in: services/authService.js (mfaVerify).
   */
  verify: async ({ mfaToken, code }, { ip } = {}) => {
    const found = await mfaService.userFromToken(mfaToken)
    const user = await User.findById(found.id).select('+mfaCode +mfaCodeExpires +mfaCodeAttempts')
    if (!user.mfaCode || user.mfaCodeExpires <= new Date()) throw helper.httpError(StatusCodes.BAD_REQUEST, 'auth.mfa_code_expired')
    const actual = Buffer.from(hashCode(user.id, code), 'hex')
    const expected = Buffer.from(user.mfaCode, 'hex')
    if (actual.length === expected.length && crypto.timingSafeEqual(actual, expected)) {
      user.mfaCode = undefined
      user.mfaCodeExpires = undefined
      user.mfaCodeAttempts = 0
      user.mfaCodeSentAt = undefined
      return user
    }
    user.mfaCodeAttempts += 1
    const locked = user.mfaCodeAttempts >= maxAttempts
    if (locked) {
      user.mfaCode = undefined
      user.mfaCodeExpires = undefined
    }
    await user.save()
    await auditService.record({
      action: locked ? 'auth.mfa_locked' : 'auth.mfa_failed',
      actorLabel: user.email,
      target: { type: 'user', id: user._id, label: user.email },
      ip,
    })
    throw helper.httpError(StatusCodes.BAD_REQUEST, locked ? 'auth.mfa_code_locked' : 'auth.mfa_code_invalid')
  },
}
