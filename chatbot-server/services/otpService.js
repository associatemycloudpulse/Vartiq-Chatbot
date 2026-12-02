// One-time codes (OTP) that prove an email address or a mobile number belongs to the signed-in person.
//  - Separate codes: an email code and a mobile code are generated apart, each from crypto.randomInt, and a code is only good for the
//    channel and the exact address / number it was sent to.
//  - Protected at rest: only an HMAC-SHA256 hash is stored (keyed with a secret derived from JWT_SECRET, bound to user + channel +
//    target), never the code; checked in constant time.
//  - Expires after constant.otp.expiresMinutes (5), allows constant.otp.maxAttempts wrong tries (counted atomically, so parallel guesses
//    do not get extra tries), a new code only after constant.otp.resendSeconds (race-proof), and is single-use: the row is deleted
//    by the one request that wins the delete.
// Imported by controllers/profileController.js.
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import { env } from '../config/env.js'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import OtpChallenge from '../models/otpChallenge.model.js'
import User from '../models/user.model.js'
import { jobId } from '../queues/queue.js'
import { auditService } from './auditService.js'
import { deliverEmail } from './mailService.js'
import { isSmsAllowed, isSmsConfigured, sendSms } from './smsService.js'

const { length, expiresMinutes, maxAttempts, resendSeconds } = constant.otp
const CHANNELS = Object.freeze({ email: 'email', phone: 'phone' })

/**
 * The address / number a channel verifies for this user ('' when there is none).
 * Used in: this file (issue, verify).
 */
const targetOf = (user, channel) => (channel === CHANNELS.email ? user.email : user.phoneE164 || '')

/**
 * The verified-flag a channel sets on the user.
 * Used in: this file (issue, verify).
 */
const flagOf = (channel) => (channel === CHANNELS.email ? 'emailVerified' : 'phoneVerified')

/**
 * HMAC-SHA256 of a code. Keyed with a secret derived from JWT_SECRET for this purpose only (a leaked hash cannot be brute-forced
 * offline without it, and a hash is useless for another person, channel or address).
 * Used in: this file (issue, verify).
 */
const hashCode = (userId, channel, target, code) => {
  const key = crypto.createHmac('sha256', env.jwtSecret).update('otp-v1').digest()
  return crypto.createHmac('sha256', key).update(`${userId}:${channel}:${target}:${code}`).digest('hex')
}

/**
 * Constant-time comparison of two hex hashes.
 * Used in: this file (verify).
 */
const sameHash = (a, b) => {
  const left = Buffer.from(a, 'hex')
  const right = Buffer.from(b, 'hex')
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

/**
 * Sends the code. Email goes through the mail queue; mobile through the SMS provider. Without a provider, production refuses (503:
 * nobody could receive it) and any other environment prints the code in the server log.
 * Throws 503 'otp.email_not_configured' / 'otp.sms_not_configured' and 502 'otp.send_failed'. The caller removes the challenge then.
 * Returns true when the code was handed to the email / SMS provider, false when there is no provider and (outside production) the
 * code was only printed in the server log, so the app can say that nothing was sent.
 * Used in: this file (issue).
 */
const deliver = async (user, channel, target, code, sentAt) => {
  if (channel === CHANNELS.email) {
    if (!helper.isEmailConfigured()) {
      if (env.isProduction) throw helper.httpError(StatusCodes.SERVICE_UNAVAILABLE, 'otp.email_not_configured')
      console.log(`[otp] Email not configured. Email code for ${target}: ${code}`)
      return false
    }
    try {
      await deliverEmail(
        {
          to: target,
          subject: `${code} is your Vartiq verification code`,
          heading: 'Verify your email address',
          content: `<p>Hi ${helper.escapeHtml(user.name)},</p>
            <p>Use this code to verify your email address:</p>
            <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:10px;color:#5b3ce8">${code}</p>
            <p>It expires in ${expiresMinutes} minutes and works once. Never share it with anyone.</p>`,
        },
        { jobId: jobId('otp-email', user.id, sentAt.getTime()) },
      )
    } catch (err) {
      console.error(`[otp] Could not email the code to ${target}: ${err.message}`)
      throw helper.httpError(StatusCodes.BAD_GATEWAY, 'otp.send_failed')
    }
    return true
  }
  if (!isSmsConfigured()) {
    if (env.isProduction) throw helper.httpError(StatusCodes.SERVICE_UNAVAILABLE, 'otp.sms_not_configured')
    console.log(`[otp] SMS not configured. Mobile code for ${target}: ${code}`)
    return false
  }
  try {
    await sendSms(target, `${code} is your Vartiq verification code. It expires in ${expiresMinutes} minutes. Never share it with anyone.`)
    return true
  } catch (err) {
    console.error(`[otp] Could not send the SMS code to ${target}: ${err.message}`)
    // The provider refused this number: trying again will not help, so say so instead of "try again in a moment".
    if (err.rejected) throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.sms_rejected')
    throw helper.httpError(StatusCodes.BAD_GATEWAY, 'otp.send_failed')
  }
}

/**
 * Writes one audit entry about a verification. Never holds a code.
 * Used in: this file (issue, verify).
 */
const audit = (user, action, channel, ip) =>
  auditService.record({ action, actor: user, target: { type: 'user', id: user._id, label: user.email }, meta: { channel }, ip })

/**
 * "j***@example.com" / "+91 ******3210": enough for the person to recognise it, not enough to learn it from the screen.
 * Used in: this file (status).
 */
const mask = (channel, target) => {
  if (!target) return ''
  if (channel === CHANNELS.email) {
    const [name, domain] = target.split('@')
    return `${name.slice(0, 1)}***@${domain}`
  }
  return `${target.slice(0, 3)} ${'*'.repeat(Math.max(0, target.length - 7))}${target.slice(-4)}`
}

/**
 * OTP service methods. Used in: controllers/profileController.js.
 */
export const otpService = {
  channels: CHANNELS,

  /**
   * What the verification screen shows, per channel: the masked address / number, whether it is verified, whether a code can be
   * asked for at all (a mobile channel needs a saved number of the SMS country), and how many seconds are left before a new code may be
   * sent and before the current one expires. Each channel counts on its own. Never holds a code.
   * Used in: controllers/profileController.js (getVerification, GET /v1/profile/verify).
   */
  status: async (user) => {
    const rows = await OtpChallenge.find({ user: user._id }).select('channel target sentAt expiresAt')
    const now = Date.now()
    const channels = {}
    for (const channel of Object.values(CHANNELS)) {
      const target = targetOf(user, channel)
      const row = rows.find((entry) => entry.channel === channel && entry.target === target && entry.expiresAt.getTime() > now)
      channels[channel] = {
        target: mask(channel, target),
        verified: Boolean(user[flagOf(channel)]),
        available: Boolean(target) && (channel === CHANNELS.email || isSmsAllowed(target)),
        resendInSeconds: row ? Math.max(0, Math.ceil((row.sentAt.getTime() + resendSeconds * 1000 - now) / 1000)) : 0,
        expiresInSeconds: row ? Math.max(0, Math.ceil((row.expiresAt.getTime() - now) / 1000)) : 0,
      }
    }
    return { channels, smsCountry: env.sms.country }
  },

  /**
   * Makes a new code for `channel` ('email' | 'phone') and sends it, replacing any older one for that channel. Throws 409
   * 'otp.already_verified', 400 'otp.no_phone' (no valid mobile number saved), 429 'otp.wait' inside the cooldown, and the delivery
   * errors of `deliver`. When delivery fails the new code is removed again, so the person can try straight away.
   * Returns { channel, expiresInSeconds, resendInSeconds, delivered }; the code itself is never returned. `delivered` is false when
   * no email / SMS provider is set up (development only: the code is in the server log), so the screen does not claim it was sent.
   * Used in: controllers/profileController.js (sendVerificationCode, POST /v1/profile/verify/send).
   */
  issue: async (user, channel, { ip } = {}) => {
    if (user[flagOf(channel)]) throw helper.httpError(StatusCodes.CONFLICT, 'otp.already_verified')
    const target = targetOf(user, channel)
    if (!target) throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.no_phone')
    // National SMS: only numbers of the configured country (SMS_COUNTRY) are texted.
    if (channel === CHANNELS.phone && !isSmsAllowed(target)) throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.sms_national_only', { country: env.sms.country })

    const code = String(crypto.randomInt(0, 10 ** length)).padStart(length, '0')
    const sentAt = new Date()
    const fresh = {
      target,
      codeHash: hashCode(user.id, channel, target, code),
      attempts: 0,
      sentAt,
      expiresAt: new Date(sentAt.getTime() + expiresMinutes * 60 * 1000),
    }
    // Replaces the row only when the last code is older than the cooldown. When one is younger, the filter matches nothing, the
    // upsert tries to insert a second row for this user + channel, and the unique index refuses it: that is the cooldown, with no
    // read-then-write gap for two parallel requests to slip through.
    try {
      await OtpChallenge.findOneAndUpdate(
        { user: user._id, channel, sentAt: { $lte: new Date(sentAt.getTime() - resendSeconds * 1000) } },
        { $set: fresh, $setOnInsert: { user: user._id, channel } },
        { upsert: true },
      )
    } catch (err) {
      if (err?.code !== 11000) throw err
      const current = await OtpChallenge.findOne({ user: user._id, channel }).select('sentAt')
      const wait = current ? Math.max(1, Math.ceil((current.sentAt.getTime() + resendSeconds * 1000 - Date.now()) / 1000)) : resendSeconds
      throw helper.httpError(StatusCodes.TOO_MANY_REQUESTS, 'otp.wait', { seconds: wait })
    }

    let delivered
    try {
      delivered = await deliver(user, channel, target, code, sentAt)
    } catch (err) {
      await OtpChallenge.deleteOne({ user: user._id, channel, codeHash: fresh.codeHash })
      throw err
    }
    await audit(user, 'otp.sent', channel, ip)
    return { channel, expiresInSeconds: expiresMinutes * 60, resendInSeconds: resendSeconds, delivered }
  },

  /**
   * Checks the code typed for `channel`. A wrong code costs one of the constant.otp.maxAttempts tries (counted before the comparison, in
   * one atomic update); the last wrong one deletes the code, so a new one has to be asked for. The right code is used up (deleted) by
   * exactly one request, then emailVerified / phoneVerified becomes true. Throws 400 'otp.expired' (none, expired, used or locked),
   * 400 'otp.invalid' and 409 'otp.already_verified'. Returns { channel, verified: true }.
   * Used in: controllers/profileController.js (confirmVerificationCode, POST /v1/profile/verify/confirm).
   */
  verify: async (user, channel, code, { ip } = {}) => {
    const flag = flagOf(channel)
    if (user[flag]) throw helper.httpError(StatusCodes.CONFLICT, 'otp.already_verified')
    const target = targetOf(user, channel)

    // Takes one attempt first: parallel guesses each take their own, so none gets more than maxAttempts tries in total.
    const challenge = await OtpChallenge.findOneAndUpdate(
      { user: user._id, channel, target, expiresAt: { $gt: new Date() }, attempts: { $lt: maxAttempts } },
      { $inc: { attempts: 1 } },
      { new: true },
    )
    if (!challenge) throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.expired')

    if (!sameHash(hashCode(user.id, channel, target, String(code)), challenge.codeHash)) {
      const locked = challenge.attempts >= maxAttempts
      if (locked) {
        await OtpChallenge.deleteOne({ _id: challenge._id })
        await audit(user, 'otp.locked', channel, ip)
        throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.expired')
      }
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.invalid', { left: maxAttempts - challenge.attempts })
    }

    // Single use: of two requests carrying the right code at the same moment, only one deletes the row and passes.
    const used = await OtpChallenge.deleteOne({ _id: challenge._id, codeHash: challenge.codeHash })
    if (used.deletedCount !== 1) throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.expired')

    // The address / number must still be the one the code was sent to (a profile change in between would have changed it).
    const result = await User.updateOne({ _id: user._id, ...(channel === CHANNELS.email ? { email: target } : { phoneE164: target }) }, { $set: { [flag]: true } })
    if (!result.matchedCount) throw helper.httpError(StatusCodes.BAD_REQUEST, 'otp.expired')
    user[flag] = true
    await audit(user, 'otp.verified', channel, ip)
    return { channel, verified: true }
  },
}
