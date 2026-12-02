// Team management: list dashboard teammates, invite an inbox agent by email, and deactivate or delete an agent.
// Also the admin's CRUD for human support agents (role "agent").
// Imported by controllers/teamController.js.
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import { isValidPhoneNumber, parsePhoneNumberFromString } from 'libphonenumber-js'
import { env } from '../config/env.js'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import Conversation from '../models/conversation.model.js'
import User from '../models/user.model.js'
import { disconnectUser } from '../socket/index.js'
import { jobId } from '../queues/queue.js'
import { auditService } from './auditService.js'
import { broadcastToAgents } from './conversationService.js'
import { deliverEmail } from './mailService.js'
import { hashInviteToken } from './invitationService.js'
import { sessionService } from './sessionService.js'

/**
 * Fields the inbox and the Team tab need for one teammate.
 * Used in: this file (list, invite).
 */
const toTeammate = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  role: user.role,
})

/**
 * Fields the admin's agent management needs for one human agent: teammate fields plus account status and activity.
 * Used in: this file (listAgents, getAgent, createAgent, updateAgent, deactivateAgent).
 */
// Fields the invitation status needs but a plain read leaves out (the hash itself is never sent): the password (only to know one exists), the
// link's expiry and when it was sent. Used in: this file (findAgent, listAgents).
const INVITATION_FIELDS = '+password +inviteExpiresAt +resetCodeSentAt'

/**
 * Where the agent's invitation stands, for the admin's table: 'accepted' (they chose a password, even if deactivated since), 'pending' (sent, link still
 * valid), 'expired' (sent, link no longer valid: send it again) or 'cancelled' (deactivated before accepting). `sentAt` / `expiresAt` are null when unknown.
 * Used in: this file (toAgent).
 */
const invitationOf = (user) => {
  const sentAt = user.resetCodeSentAt ?? null
  const expiresAt = user.inviteExpiresAt ?? null
  if (user.status === constant.userStatus.active || (user.status === constant.userStatus.inactive && user.password)) return { status: 'accepted', sentAt, expiresAt: null }
  if (user.status === constant.userStatus.inactive) return { status: 'cancelled', sentAt, expiresAt: null }
  return { status: expiresAt && expiresAt <= new Date() ? 'expired' : 'pending', sentAt, expiresAt }
}

const toAgent = (user) => ({
  ...toTeammate(user),
  status: user.status,
  invitation: invitationOf(user),
  userId: user.userId || '',
  countryCallingCode: user.countryCallingCode || '',
  mobileNumber: user.mobileNumber || '',
  phoneE164: user.phoneE164 || '',
  emailVerified: Boolean(user.emailVerified),
  phoneVerified: Boolean(user.phoneVerified),
  // This agent's own limit of open conversations, or null while the workspace limit applies.
  maxActiveConversations: user.maxActiveConversations ?? null,
  lastLoginAt: user.lastLoginAt ?? null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
})

/**
 * Loads a human support agent by id, or throws 404 'team.agent_not_found'. Admin and legacy user accounts
 * are never returned, so the agent APIs cannot read or change them.
 * Used in: this file (getAgent, updateAgent, deactivateAgent).
 */
const findAgent = async (id) => {
  const agent = await User.findOne({ _id: id, role: constant.role.agent }).select(INVITATION_FIELDS)
  if (!agent) throw helper.httpError(StatusCodes.NOT_FOUND, 'team.agent_not_found')
  return agent
}

/**
 * Throws 409 'auth.email_exist' when any account (admin, agent or user) other than `exceptId` uses the email.
 * Emails are stored lower-cased, so the check is case-insensitive.
 * Used in: this file (createAgent, updateAgent).
 */
/**
 * Throws 400 'contact.phone_invalid' unless the phone is empty or a real international number such as +919876543210.
 * Used in: this file (createAgent, updateAgent).
 */
const assertPhone = (phone) => {
  if (phone && !isValidPhoneNumber(phone)) throw helper.httpError(StatusCodes.BAD_REQUEST, 'contact.phone_invalid')
  // Only numbers of PHONE_COUNTRY (India by default) are accepted for now; a number is never verified by SMS.
  if (phone && env.phoneCountry && parsePhoneNumberFromString(phone)?.country !== env.phoneCountry) {
    throw helper.httpError(StatusCodes.BAD_REQUEST, 'team.phone_country')
  }
}

/**
 * Throws 409 'auth.phone_exist' when another account already uses this phone number (compared as E.164).
 * Used in: this file (invite, createAgent, updateAgent).
 */
const assertPhoneFree = async (phone, exceptId) => {
  if (await User.phoneTaken(phone, exceptId)) throw helper.httpError(StatusCodes.CONFLICT, 'auth.phone_exist')
}

/**
 * The phone number of an invitation as one E.164 string: "+91" + "98765 43210" -> "+919876543210". Without the two parts it falls back to
 * `phone` as sent. Used in: this file (invite, createAgent).
 */
const phoneFromParts = ({ countryCallingCode, mobileNumber, phone }) => {
  // Only one of the two parts is a mistake, not "no number": the form must send both or neither.
  if (Boolean(countryCallingCode) !== Boolean(mobileNumber)) throw helper.httpError(StatusCodes.BAD_REQUEST, 'contact.phone_invalid')
  if (countryCallingCode && mobileNumber) return `+${String(countryCallingCode).replace(/\D/g, '')}${String(mobileNumber).replace(/\D/g, '')}`
  return phone || ''
}

const assertEmailFree = async (email, exceptId, { forInvite = false } = {}) => {
  const filter = exceptId ? { email, _id: { $ne: exceptId } } : { email }
  const found = await User.findOne(filter).select('status role')
  if (!found) return
  // An agent already invited with this address who has not accepted yet: tell the admin to resend instead of creating again.
  const waiting = forInvite && found.role === constant.role.agent && found.status === constant.userStatus.pendingVerification
  throw helper.httpError(StatusCodes.CONFLICT, waiting ? 'team.invite_pending' : 'auth.email_exist')
}

/**
 * Marks an account inactive (it can no longer sign in or use its token), ends its sessions and closes its live inbox connection.
 * Used in: this file (remove, deactivateAgent).
 */
const deactivate = async (member) => {
  member.status = constant.userStatus.inactive
  // An unused invitation link or password-reset code must not come back to life if the account is switched on again later.
  member.inviteTokenHash = undefined
  member.inviteExpiresAt = undefined
  member.resetCode = undefined
  member.resetCodeExpires = undefined
  await member.save()
  await sessionService.revokeAll(member._id, 'deactivated')
  await disconnectUser(member._id)
}

/**
 * Stores a password-setup code on the user and emails it. Without SMTP: outside production the code is printed in the
 * server log; in production the request fails (503) because nobody could ever receive the code.
 * Deletes the new account when the email cannot be sent, so the admin can invite that address again.
 * `options` change the code's lifetime and the email's wording for other kinds of invitation: { expiresMinutes, subject(code),
 * heading, intro }; the defaults are the agent invite.
 * Used in: this file (invite, createAgent) and services/marketingService.js (approveDemoRequest).
 */
export const sendInviteCode = async (user, options = {}) => {
  const { length } = constant.resetCode
  const {
    expiresMinutes = constant.resetCode.expiresMinutes,
    subject = (code) => `${code} is your Vartiq invite code`,
    heading = 'You are invited to the inbox',
    // true when the account already existed (a resend): a failed email must not delete it.
    keepAccount = false,
    intro = 'Use this verification code to set your password:',
    // Where the person signs in afterwards: the agent sign-in by default, /customer/login for a demo account.
    signInPath = '/dashboard/agent/login',
  } = options
  // 4320 minutes read better as 72 hours.
  const lifetime = expiresMinutes >= 120 ? `${Math.round(expiresMinutes / 60)} hours` : `${expiresMinutes} minutes`
  const code = helper.generateResetCode(length)
  user.resetCode = helper.hashResetCode(user.id, code)
  user.resetCodeExpires = new Date(Date.now() + expiresMinutes * 60 * 1000)
  user.resetCodeAttempts = 0
  user.resetCodeSentAt = new Date()
  await user.save()

  if (!helper.isEmailConfigured()) {
    if (env.isProduction) {
      if (!keepAccount) await User.deleteOne({ _id: user._id })
      throw helper.httpError(StatusCodes.SERVICE_UNAVAILABLE, 'auth.email_not_configured')
    }
    console.log(`[team] Email not configured. Invite code for ${user.email}: ${code}`)
    return
  }

  const appUrl = (env.clientUrls[0] || 'http://localhost:5173').replace(/\/+$/, '')
  // Queued when Redis is on (sent by a worker, with retries); otherwise sent now, and a failure is reported below.
  try {
    await deliverEmail(
      {
        to: user.email,
        subject: subject(code),
        heading,
        content: `<p>Hi ${helper.escapeHtml(user.name)},</p>
          <p>${intro}</p>
          <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:10px;color:#5b3ce8">${code}</p>
          <p>Open <a href="${appUrl}/forgot-password">${appUrl}/forgot-password</a>, enter your email and this code, then choose a password.</p>
          <p>After that, sign in at <a href="${appUrl}${signInPath}">${appUrl}${signInPath}</a>.</p>
          <p>The code expires in ${lifetime}. Never share it with anyone.</p>`,
      },
      { jobId: jobId('invite', user.id, user.resetCodeSentAt.getTime()) },
    )
  } catch (err) {
    console.error(`[team] Could not email the invite code to ${user.email}: ${err.message}`)
    if (!keepAccount) await User.deleteOne({ _id: user._id })
    throw helper.httpError(StatusCodes.BAD_GATEWAY, 'auth.email_send_failed')
  }
}

/**
 * Makes a new invitation link for a pending agent and emails it, replacing any earlier link. The link carries a random token (only
 * its SHA-256 hash is stored, valid constant.invitation.expiresHours); on the page it opens the agent verifies their email and mobile
 * number with separate codes and only then chooses a password (services/invitationService.js). Without SMTP: outside production the link
 * is printed in the server log; in production the request fails (503). A failed email deletes the account unless `keepAccount`.
 * Used in: this file (invite, createAgent, sendSetupCode).
 */
export const sendInvitation = async (user, { keepAccount = false } = {}) => {
  const { expiresHours } = constant.invitation
  const token = crypto.randomBytes(32).toString('base64url')
  // What the account had before this invitation, so a failed resend leaves the link the agent already holds working.
  const previous = { hash: user.inviteTokenHash, expires: user.inviteExpiresAt, sentAt: user.resetCodeSentAt }
  user.inviteTokenHash = hashInviteToken(token)
  user.inviteExpiresAt = new Date(Date.now() + expiresHours * 60 * 60 * 1000)
  user.resetCodeSentAt = new Date()
  await user.save()

  const appUrl = (env.clientUrls[0] || 'http://localhost:5173').replace(/\/+$/, '')
  const link = `${appUrl}/accept-invitation?token=${token}`
  // A new account is removed when its first invitation cannot be emailed; a resend only puts the earlier link and cooldown back, so the
  // admin can try again at once.
  const dropAccount = async () => {
    if (!keepAccount) return User.deleteOne({ _id: user._id })
    user.inviteTokenHash = previous.hash
    user.inviteExpiresAt = previous.expires
    user.resetCodeSentAt = previous.sentAt
    return user.save()
  }
  // The workspace (company) name when the admin set one, so the agent sees who invited them.
  const workspace = user.workspace && user.workspace !== constant.defaultWorkspace ? user.workspace : ''
  const forWorkspace = workspace ? ` for <b>${helper.escapeHtml(workspace)}</b>` : ''

  if (!helper.isEmailConfigured()) {
    if (env.isProduction) {
      await dropAccount()
      throw helper.httpError(StatusCodes.SERVICE_UNAVAILABLE, 'auth.email_not_configured')
    }
    console.log(`[team] Email not configured. Invitation link for ${user.email}: ${link}`)
    return
  }
  try {
    await deliverEmail(
      {
        to: user.email,
        subject: workspace ? `You are invited to join ${workspace} on Vartiq` : 'You are invited to join Vartiq',
        heading: 'You are invited to the inbox',
        content: `<p>Hi ${helper.escapeHtml(user.name)},</p>
          <p>An admin invited you to answer customers${forWorkspace} in Vartiq. Before you can sign in, confirm that this email address is yours with a code, then choose your own password.</p>
          <p style="margin:24px 0"><a href="${link}" style="background:#5b3ce8;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Accept the invitation</a></p>
          <p>Or open this link: <a href="${link}">${link}</a></p>
          <p>The link works for ${Math.round(expiresHours / 24)} days. Never share it with anyone.</p>`,
      },
      { jobId: jobId('invitation', user.id, user.resetCodeSentAt.getTime()) },
    )
  } catch (err) {
    console.error(`[team] Could not email the invitation to ${user.email}: ${err.message}`)
    await dropAccount()
    throw helper.httpError(StatusCodes.BAD_GATEWAY, 'auth.email_send_failed')
  }
}

/**
 * Writes one audit entry about an agent account: who did it (`actor`, the signed-in admin), what, and the account (its email
 * is the label, kept even after the account is deleted). `meta` holds small facts only, never a password, code or the
 * values that changed. Recording never blocks the action (services/auditService.js).
 * Used in: this file (every action that creates, changes, deactivates or deletes an agent).
 */
const audit = (actor, action, user, { meta, ip } = {}) =>
  auditService.record({ action, actor, target: { type: 'user', id: user._id, label: user.email }, meta, ip })

/**
 * Team service methods. Used in: controllers/teamController.js.
 */
export const teamService = {
  /**
   * Active admins and agents. Used in: controllers/teamController.js (list, GET /v1/team).
   */
  list: async () => {
    const users = await User.find({
      role: { $in: constant.staffRoles },
      status: constant.userStatus.active,
    }).sort({ role: 1, name: 1 })
    return users.map(toTeammate)
  },

  /**
   * Invites an agent (admin only: the route is guarded by authorize(teamManage)). Needs the name and a unique email; the mobile number (country calling code + number) is optional. The account is created with role "agent" (whatever the request sends), status
   * 'pending_verification' and NO password; a 6-digit setup code is emailed, and when the agent uses it to choose a password the account
   * becomes active (authService.resetPassword). Throws 400 'contact.phone_invalid', 409 'auth.email_exist' and 409 'auth.phone_exist'.
   * Used in: controllers/teamController.js (invite, POST /v1/team/invite).
   */
  invite: async (inviter, { name, email, countryCallingCode, mobileNumber, phone }, { ip } = {}) => {
    // The mobile number is optional (nothing needs it verified); when given it must be a real number nobody else uses.
    const number = phoneFromParts({ countryCallingCode, mobileNumber, phone })
    assertPhone(number)
    await assertEmailFree(email)
    if (number) await assertPhoneFree(number)

    const user = await User.create({
      name,
      email,
      phone: number,
      company: inviter.company || '',
      workspace: inviter.workspace || constant.defaultWorkspace,
      role: constant.role.agent,
      status: constant.userStatus.pendingVerification,
    })
    await sendInvitation(user)
    await audit(inviter, 'agent.invited', user, { ip })
    return toAgent(user)
  },

  /**
   * Emails an existing agent a fresh 6-digit setup code (the same email as an invite) so they can choose a password, for an agent
   * whose first code expired or never arrived. One code a minute per agent; the old code stops working. Throws 404
   * 'team.agent_not_found', 409 'team.agent_inactive' for a deactivated agent and 429 'team.code_wait' inside the minute.
   * Used in: controllers/teamController.js (sendSetupCode, POST /v1/team/agents/:id/send-code).
   */
  sendSetupCode: async (actor, id, { ip } = {}) => {
    // The invitation fields are not selected by default; a failed resend needs them to put the earlier link back (sendInvitation).
    const agent = await User.findOne({ _id: id, role: constant.role.agent }).select('+resetCodeSentAt +inviteTokenHash +inviteExpiresAt')
    if (!agent) throw helper.httpError(StatusCodes.NOT_FOUND, 'team.agent_not_found')
    if (agent.status === constant.userStatus.inactive) throw helper.httpError(StatusCodes.CONFLICT, 'team.agent_inactive')
    const waitMs = constant.resetCode.resendSeconds * 1000 - (Date.now() - (agent.resetCodeSentAt?.getTime() ?? 0))
    if (waitMs > 0) throw helper.httpError(StatusCodes.TOO_MANY_REQUESTS, 'team.code_wait')
    // A pending agent gets a new invitation link (the old one stops working); an active agent gets a password-reset code.
    if (agent.status === constant.userStatus.pendingVerification) await sendInvitation(agent, { keepAccount: true })
    else await sendInviteCode(agent, { keepAccount: true })
    await audit(actor, 'agent.code_sent', agent, { ip })
    return { id: agent.id, email: agent.email }
  },

  /**
   * The live sign-ins of one agent (browser, IP, last seen, expiry), newest first. Throws 404 'team.agent_not_found'.
   * Used in: controllers/teamController.js (listSessions, GET /v1/team/agents/:id/sessions).
   */
  listSessions: async (id) => {
    const agent = await findAgent(id)
    return sessionService.listActive(agent._id)
  },

  /**
   * Ends every live session of one agent and closes their inbox connection; the agent can sign in again with their password.
   * Returns { revoked } (how many sessions were ended). Throws 404 'team.agent_not_found'.
   * Used in: controllers/teamController.js (revokeSessions, POST /v1/team/agents/:id/sessions/revoke).
   */
  revokeSessions: async (actor, id, { ip } = {}) => {
    const agent = await findAgent(id)
    const revoked = await sessionService.revokeAll(agent._id, 'admin')
    await disconnectUser(agent._id)
    await audit(actor, 'agent.sessions_revoked', agent, { meta: { revoked }, ip })
    return { revoked }
  },

  /**
   * Deactivates an agent so they can no longer sign in, and closes their live inbox connection.
   * Admins and the signed-in user cannot be removed.
   * Used in: controllers/teamController.js (remove, POST /v1/team/remove).
   */
  remove: async (actor, { userId }, { ip } = {}) => {
    if (String(userId) === String(actor._id)) throw helper.httpError(StatusCodes.FORBIDDEN, 'team.cannot_remove_self')

    const member = await User.findById(userId)
    if (!member || member.role !== constant.role.agent) throw helper.httpError(StatusCodes.BAD_REQUEST, 'team.not_agent')

    await deactivate(member)
    await audit(actor, 'agent.deactivated', member, { ip })
    return { id: member.id }
  },

  /**
   * All human agents (active and inactive), optionally filtered by status, sorted by name.
   * Used in: controllers/teamController.js (listAgents, GET /v1/team/agents).
   */
  listAgents: async ({ status } = {}) => {
    const agents = await User.find({ role: constant.role.agent, ...(status && { status }) }).select(INVITATION_FIELDS).sort({ name: 1 })
    return agents.map(toAgent)
  },

  /**
   * One human agent. Used in: controllers/teamController.js (getAgent, GET /v1/team/agents/:id).
   */
  getAgent: async (id) => toAgent(await findAgent(id)),

  /**
   * Creates an agent in the admin's workspace. The role is always "agent", whatever the request sends.
   * An admin never chooses an agent's password: this is always an invitation. The mobile number is optional, the account is
   * 'pending_verification' with no password, and an invitation link is emailed; the agent verifies email and mobile and then
   * picks their own password (services/invitationService.js). A `password` in the request is dropped by the validator.
   * If the invitation email cannot be sent the new account is removed again (sendInvitation), so nothing half-created is left.
   * Used in: controllers/teamController.js (createAgent, POST /v1/team/agents).
   */
  createAgent: async (admin, { name, email, phone: typedPhone, countryCallingCode, mobileNumber, maxActiveConversations }, { ip } = {}) => {
    // The mobile number is optional (nothing needs it verified); when given it must be a real number nobody else uses.
    const phone = phoneFromParts({ countryCallingCode, mobileNumber, phone: typedPhone })
    assertPhone(phone)
    await assertEmailFree(email, undefined, { forInvite: true })
    if (phone) await assertPhoneFree(phone)

    const agent = await User.create({
      name,
      email,
      phone: phone || '',
      maxActiveConversations: maxActiveConversations ?? null,
      company: admin.company || '',
      workspace: admin.workspace || constant.defaultWorkspace,
      role: constant.role.agent,
      status: constant.userStatus.pendingVerification,
    })
    await sendInvitation(agent)
    await audit(admin, 'agent.created', agent, { ip })
    return toAgent(agent)
  },

  /**
   * Updates an agent's name, email, phone and/or open-conversation limit, recorded as 'agent.updated' (field names only).
   * Role, status and password are never changed here: an admin cannot set an agent's password (the agent picks it from the
   * emailed invitation or setup code), and a `password` in the request is dropped by the validator.
   * Used in: controllers/teamController.js (updateAgent, PATCH /v1/team/agents/:id).
   */
  updateAgent: async (actor, id, { name, email, phone, maxActiveConversations }, { ip } = {}) => {
    const agent = await findAgent(id)
    // A number that is new or changed must be real; the one the agent already has is accepted as it is.
    if (phone !== agent.phone) {
      assertPhone(phone)
      await assertPhoneFree(phone, agent._id)
    }
    // Only the NAMES of what changed are recorded, never the values (no old / new email).
    const changed = []
    if (email && email !== agent.email) changed.push('email')
    if (name && name !== agent.name) changed.push('name')
    if (phone !== undefined && phone !== agent.phone) changed.push('phone')
    if (maxActiveConversations !== undefined && maxActiveConversations !== (agent.maxActiveConversations ?? null)) changed.push('maxActiveConversations')
    if (email && email !== agent.email) {
      await assertEmailFree(email, agent._id)
      agent.email = email
    }
    if (name) agent.name = name
    if (phone !== undefined) agent.phone = phone
    if (maxActiveConversations !== undefined) agent.maxActiveConversations = maxActiveConversations
    await agent.save()
    if (changed.length) await audit(actor, 'agent.updated', agent, { meta: { fields: changed }, ip })
    return toAgent(agent)
  },

  /**
   * Deactivates an agent (soft delete: the account and its conversation history are kept). Repeating it is harmless.
   * Used in: controllers/teamController.js (deactivateAgent, POST /v1/team/agents/:id/deactivate).
   */
  deactivateAgent: async (actor, id, { ip } = {}) => {
    const agent = await findAgent(id)
    if (agent.status !== constant.userStatus.inactive) {
      await deactivate(agent)
      await audit(actor, 'agent.deactivated', agent, { ip })
    }
    return toAgent(agent)
  },

  /**
   * Switches a deactivated agent back on. An agent who had set a password becomes active again with the same password; one who never finished the
   * invitation goes back to pending (the admin sends a new invitation, the old link is dead). Sessions ended by the deactivation stay ended, and any
   * token issued before this moment is refused (passwordChangedAt), so the agent signs in again and gets new tokens. An agent who is not
   * deactivated is returned as is. Throws 404 'team.agent_not_found'.
   * Used in: controllers/teamController.js (reactivateAgent, POST /v1/team/agents/:id/reactivate).
   */
  reactivateAgent: async (actor, id, { ip } = {}) => {
    const agent = await User.findOne({ _id: id, role: constant.role.agent }).select(INVITATION_FIELDS)
    if (!agent) throw helper.httpError(StatusCodes.NOT_FOUND, 'team.agent_not_found')
    if (agent.status === constant.userStatus.inactive) {
      agent.status = agent.password ? constant.userStatus.active : constant.userStatus.pendingVerification
      // Same one-second margin as a password change (models/user.model.js): tokens from before now are refused, the next sign-in's token is not.
      agent.passwordChangedAt = new Date(Date.now() - 1000)
      await agent.save()
      await audit(actor, 'agent.reactivated', agent, { meta: { status: agent.status }, ip })
    }
    return toAgent(agent)
  },

  /**
   * Permanently deletes an agent's account (admin and legacy user accounts are never touched). They are signed out
   * everywhere first. Their unresolved conversations go back to the unassigned queue (and every agent's inbox is
   * updated live); resolved ones keep the agent's name as history. Messages they wrote stay, under the saved name.
   * Used in: controllers/teamController.js (deleteAgent, POST /v1/team/agents/:id/delete).
   */
  deleteAgent: async (actor, id, { ip } = {}) => {
    const agent = await findAgent(id)
    await disconnectUser(agent._id)

    const previous = { assignee: agent._id, assigneeName: agent.name }
    const resolved = constant.conversationStatus.resolved
    const waiting = await Conversation.find({ assignee: agent._id, status: { $ne: resolved } }).select('_id')
    await Conversation.updateMany(
      { assignee: agent._id, status: { $ne: resolved } },
      { $set: { assignee: null, assigneeName: null, assignedAt: null } },
    )
    await Conversation.updateMany({ assignee: agent._id, status: resolved }, { $set: { assignee: null, assigneeName: agent.name } })
    await User.deleteOne({ _id: agent._id })

    const moved = await Conversation.find({ _id: { $in: waiting.map((conversation) => conversation._id) } }).populate('contact')
    await Promise.all(moved.map((conversation) => broadcastToAgents(conversation, false, previous)))
    await audit(actor, 'agent.deleted', agent, { meta: { conversationsReturnedToQueue: waiting.length }, ip })
    return { id: agent.id }
  },
}
