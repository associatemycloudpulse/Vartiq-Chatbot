// What an invited agent does with the link in their invitation email, before they have an account they can sign in to:
//   1. see who they are invited as and what is verified (status),
//   2. verify the email address and the mobile number with separate one-time codes (sendCode / verify; services/otpService.js),
//   3. choose a password (setPassword) - allowed only once BOTH are verified.
// The link carries a random token; only its SHA-256 hash is stored (User.inviteTokenHash), it expires, and it is used up when the
// password is set. Imported by controllers/invitationController.js.
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import { env } from '../config/env.js'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import User from '../models/user.model.js'
import { jobId } from '../queues/queue.js'
import { auditService } from './auditService.js'
import { deliverEmail } from './mailService.js'
import { otpService } from './otpService.js'
import { isSmsConfigured, sendSms } from './smsService.js'

/**
 * SHA-256 of an invitation token (what is stored and looked up). Used in: this file and services/teamService.js (sendInvitation).
 */
export const hashInviteToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')

/**
 * The pending invited agent a token belongs to, or throws 404 'invitation.invalid' (unknown, expired, already used, or the account
 * is no longer pending). The answer is the same for every reason, so a token cannot be probed.
 * Used in: this file (every method).
 */
const findInvitee = async (token) => {
  const user = await User.findOne({
    inviteTokenHash: hashInviteToken(token),
    inviteExpiresAt: { $gt: new Date() },
    role: constant.role.agent,
    status: constant.userStatus.pendingVerification,
  }).select('+inviteTokenHash +inviteExpiresAt')
  if (!user) throw helper.httpError(StatusCodes.NOT_FOUND, 'invitation.invalid')
  return user
}

/**
 * Tells a newly activated agent, by email and by SMS, that the account exists: the login ID (their email address) and where to sign in.
 * A password is never part of either message. The two sends are independent and best-effort: a failure of one (or both) is logged and
 * recorded in the audit trail but never undoes the activation. Without SMTP / an SMS provider the message is printed in the server log
 * outside production, so it can be seen in development; in production a missing provider counts as a failed send.
 * Returns { email, sms } (true when that message was sent or logged).
 * Used in: this file (setPassword).
 */
const sendActivationNotice = async (user) => {
  const appUrl = (env.clientUrls[0] || 'http://localhost:5173').replace(/\/+$/, '')
  const loginUrl = `${appUrl}/dashboard/agent/login`
  const loginId = user.userId || user.email
  const text = `Hi ${user.name}, your Vartiq agent account is active. Login ID: ${loginId}. Sign in at ${loginUrl} with the password you just set.`

  const byEmail = async () => {
    if (!helper.isEmailConfigured()) {
      if (env.isProduction) throw new Error('email is not configured')
      console.log(`[team] Email not configured. Activation notice for ${user.email}: ${text}`)
      return
    }
    await deliverEmail(
      {
        to: user.email,
        subject: 'Your Vartiq account is active',
        heading: 'Your account is ready',
        content: `<p>Hi ${helper.escapeHtml(user.name)},</p>
          <p>Your agent account is active. You can sign in now.</p>
          <p><b>Login ID:</b> ${helper.escapeHtml(loginId)}<br><b>Sign in at:</b> <a href="${loginUrl}">${loginUrl}</a></p>
          <p>Use the password you chose when you accepted the invitation. We never send passwords by email or SMS.</p>
          <p>If this was not you, tell your admin straight away.</p>`,
      },
      { jobId: jobId('activated', user.id, Date.now()) },
    )
  }
  const bySms = async () => {
    // No mobile number, or no SMS provider: only the email notice is sent (the mobile number is optional and SMS is not required).
    if (!user.phoneE164) return
    if (!isSmsConfigured()) {
      if (env.isProduction) return
      console.log(`[team] SMS not configured. Activation notice for ${user.phoneE164}: ${text}`)
      return
    }
    await sendSms(user.phoneE164, text)
  }

  const [email, sms] = await Promise.allSettled([byEmail(), bySms()])
  for (const [channel, result] of [['email', email], ['SMS', sms]]) {
    if (result.status === 'rejected') console.error(`[team] Could not send the activation ${channel} to ${user.email}: ${result.reason?.message}`)
  }
  return { email: email.status === 'fulfilled', sms: sms.status === 'fulfilled' }
}

/**
 * Invitation service methods. Used in: controllers/invitationController.js.
 */
export const invitationService = {
  /**
   * What the invitation page shows: the invitee's name, the state of each channel (masked address / number, verified, resend and expiry
   * countdowns; see otpService.status) and whether the password step is open (both verified).
   * Used in: controllers/invitationController.js (status, POST /v1/invitations/status).
   */
  status: async (token) => {
    const user = await findInvitee(token)
    const { channels, smsCountry } = await otpService.status(user)
    return { name: user.name, channels, smsCountry, passwordReady: channels.email.verified }
  },

  /**
   * Sends a one-time code to the invitee's email or mobile number; each channel has its own code and cooldown.
   * Used in: controllers/invitationController.js (sendCode, POST /v1/invitations/send-code).
   */
  sendCode: async (token, channel, { ip } = {}) => otpService.issue(await findInvitee(token), channel, { ip }),

  /**
   * Checks the code of one channel; the other channel is not touched. Returns { channel, verified, passwordReady }.
   * Used in: controllers/invitationController.js (verify, POST /v1/invitations/verify).
   */
  verify: async (token, channel, code, { ip } = {}) => {
    const user = await findInvitee(token)
    const result = await otpService.verify(user, channel, code, { ip })
    return { ...result, passwordReady: Boolean(user.emailVerified) }
  },

  /**
   * Sets the first password and activates the account - only when the email is verified (403
   * 'invitation.verify_first' otherwise). The token is claimed first, so it works once even for two requests at the same moment.
   * The agent signs in afterwards as usual (no session is made here).
   * Used in: controllers/invitationController.js (setPassword, POST /v1/invitations/set-password).
   */
  setPassword: async (token, password, { ip } = {}) => {
    const user = await findInvitee(token)
    if (!user.emailVerified) throw helper.httpError(StatusCodes.FORBIDDEN, 'invitation.verify_first')
    const claimed = await User.updateOne(
      { _id: user._id, inviteTokenHash: user.inviteTokenHash },
      { $unset: { inviteTokenHash: 1, inviteExpiresAt: 1, resetCode: 1, resetCodeExpires: 1, resetCodeSentAt: 1 } },
    )
    if (!claimed.modifiedCount) throw helper.httpError(StatusCodes.NOT_FOUND, 'invitation.invalid')
    user.password = password
    user.status = constant.userStatus.active
    await user.save()
    await auditService.record({ action: 'agent.activated', actorLabel: user.email, target: { type: 'user', id: user._id, label: user.email }, ip })
    // After the account is saved and active: a confirmation to the registered email and mobile number (no password in it).
    const notice = await sendActivationNotice(user)
    await auditService.record({ action: 'agent.activation_notice', actorLabel: user.email, target: { type: 'user', id: user._id, label: user.email }, meta: notice, ip })
    return { email: user.email }
  },
}
