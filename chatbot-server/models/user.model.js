// User model ("users" collection): admins (created in the database) and agents (invited by an admin)
// who sign in to the dashboard. Legacy "user" accounts may exist but cannot sign in. An agent is a User with role "agent": there
// is no separate Agent collection, so the identity fields below (userId = the email, phone parts, verification flags) live here.
// Imported by middleware/verifyToken.js, services/authService.js, services/profileService.js.
import bcrypt from 'bcryptjs'
import { parsePhoneNumberFromString } from 'libphonenumber-js'
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import { effectivePermissions } from '../helpers/rolePermissions.js'
import AgentSession from './agentSession.model.js'
import toClient from './plugins/toClient.js'

/**
 * The parts of a phone number kept next to the typed `phone`: { countryCallingCode: '+91', mobileNumber: '9876543210',
 * phoneE164: '+919876543210' }, or empty strings when the number is empty or cannot be read as an international number (an older
 * account's free-text number stays in `phone` untouched).
 * Used in: this file (pre-validate hook) and scripts/migrateUserIdentity.js.
 */
export const phoneParts = (phone) => {
  const parsed = phone ? parsePhoneNumberFromString(String(phone)) : undefined
  if (!parsed?.isValid()) return { countryCallingCode: '', mobileNumber: '', phoneE164: '' }
  return { countryCallingCode: `+${parsed.countryCallingCode}`, mobileNumber: parsed.nationalNumber, phoneE164: parsed.number }
}

/**
 * Schema for a dashboard user account.
 * Used in: this file (User model below).
 */
const UserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    // Optional contact number. Login stays email + password. Used in: services/teamService.js (invite).
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    // The account's user id: its email address (lower-case), kept in step with `email` by the pre-validate hook below, so it is never
    // typed by hand. Unique like the email; filled in for older accounts by scripts/migrateUserIdentity.js.
    userId: { type: String, trim: true, lowercase: true, index: { unique: true, sparse: true } },
    // The phone split into its parts, kept in step with `phone` by the pre-validate hook below (never typed by hand): calling code
    // "+91", the national number "9876543210" and the whole E.164 number "+919876543210". Empty when there is no readable number.
    countryCallingCode: { type: String, trim: true, default: '', match: [/^\+\d{1,4}$/, 'Country calling code is not valid.'] },
    mobileNumber: { type: String, trim: true, default: '', match: [/^\d{4,14}$/, 'Mobile number is not valid.'] },
    // Unique like the email: one number belongs to one account. Accounts with no readable number have '' and are left out of the index.
    phoneE164: {
      type: String,
      trim: true,
      default: '',
      match: [/^\+[1-9]\d{6,14}$/, 'Phone number is not in E.164 format.'],
      index: { unique: true, partialFilterExpression: { phoneE164: { $gt: '' } } },
    },
    // Whether the email address / phone number was proven to belong to the person (a code was entered). False until a flow sets it;
    // nothing refuses sign-in on these yet.
    emailVerified: { type: Boolean, default: false },
    phoneVerified: { type: Boolean, default: false },
    // The password's bcrypt hash (the field is called `password`; the pre-save hook below hashes whatever is set, and the plain text is
    // never stored). Not returned by queries unless .select('+password').
    // Required for every account except an invited agent who is still pending_verification: that account has NO password until they
    // choose one with the emailed code. An invited agent deactivated before choosing one stays without a password (reactivating returns them to pending).
    password: {
      type: String,
      required() {
        if (this.status === constant.userStatus.pendingVerification) return false
        return !(this.status === constant.userStatus.inactive && this.role === constant.role.agent && !this.password)
      },
      select: false,
    },
    company: { type: String, trim: true, default: '' },
    workspace: { type: String, trim: true, default: constant.defaultWorkspace },
    // One of four separate roles: user, admin, agent or demo (constant.role). Legacy capitalised values are rewritten once by
    // scripts/migrateRoles.js (npm run migrate:roles); an agent is never turned into an admin.
    role: { type: String, enum: Object.values(constant.role), default: constant.role.user },
    // Inactive users cannot log in or use their token.
    status: { type: String, enum: Object.values(constant.userStatus), default: constant.userStatus.active },
    lastLoginAt: { type: Date },
    // Chosen by the agent in the inbox (constant.availability). Older accounts have none and count as online.
    availability: { type: String, enum: Object.values(constant.availability), default: constant.availability.online },
    // Most open conversations this agent may hold; null = the workspace limit (Settings → General). Used in: services/agentCapacity.js.
    maxActiveConversations: { type: Number, min: constant.assignment.minActive, max: constant.assignment.maxActive, default: null },
    // When this agent was last given a conversation automatically: the one who waited longest goes first among equals (round
    // robin). Used in: services/assignmentService.js.
    lastAssignedAt: { type: Date, default: null },
    // Profile picture: '' or a small image data URL (validated by validations/schemas.js updateAvatar).
    avatar: { type: String, default: '' },
    // Text added under the agent's public replies when signatureEnabled (services/conversationService.js sendMessage).
    messageSignature: { type: String, trim: true, maxlength: constant.profile.signatureMaxLength, default: '' },
    signatureEnabled: { type: Boolean, default: false },
    // Sound for new customer messages in the dashboard: on/off, which tone and for which chats.
    notificationSound: {
      enabled: { type: Boolean, default: constant.profile.defaultSound.enabled },
      tone: { type: String, enum: constant.profile.tones, default: constant.profile.defaultSound.tone },
      when: { type: String, enum: constant.profile.soundScopes, default: constant.profile.defaultSound.when },
    },
    // Two-step sign-in (services/mfaService.js): a superadmin always uses it; admins and agents turn it on in their profile.
    // The emailed sign-in code is kept as an HMAC with its expiry, wrong tries and send time, hidden from queries by default.
    mfaEnabled: { type: Boolean, default: false },
    mfaCode: { type: String, select: false },
    mfaCodeExpires: { type: Date, select: false },
    mfaCodeAttempts: { type: Number, default: 0, select: false },
    mfaCodeSentAt: { type: Date, select: false },
    // Invited agents only (status pending_verification): SHA-256 of the token in the invitation link, and when the link stops working.
    // Both are removed when the agent sets a password. Used in: services/invitationService.js, services/teamService.js (sendInvitation).
    inviteTokenHash: { type: String, select: false, index: { unique: true, sparse: true } },
    inviteExpiresAt: { type: Date, select: false },
    // Password-reset verification code: HMAC hash of the emailed 6-digit code, expiry, wrong tries and
    // when it was sent (for the resend cooldown). All hidden from queries by default.
    resetCode: { type: String, select: false },
    resetCodeExpires: { type: Date, select: false },
    resetCodeAttempts: { type: Number, default: 0, select: false },
    resetCodeSentAt: { type: Date, select: false },
    // When the password last changed (set by the pre-save hook). Tokens issued before it are refused, so a reset or
    // an admin-set password signs out every older session. Used in: middleware/verifyToken.js (findActiveUser).
    passwordChangedAt: { type: Date },
    // Demo accounts only: the moment access ends. Checked at sign-in and on every request (middleware/verifyToken.js), so a
    // token cannot outlive it. Staff accounts leave it empty.
    demoExpiresAt: { type: Date },
  },
  { timestamps: true },
)

// Never send password, reset-code or session bookkeeping fields to the client.
UserSchema.plugin(toClient, {
  hidden: ['password', 'resetCode', 'resetCodeExpires', 'resetCodeAttempts', 'resetCodeSentAt', 'passwordChangedAt', 'mfaCode', 'mfaCodeExpires', 'mfaCodeAttempts', 'mfaCodeSentAt'],
})

/**
 * Static: whether another account (not `exceptId`) already uses this phone number. The number is compared as E.164, so
 * "+91 98765 43210" and "+919876543210" are the same number. Empty or unreadable numbers are never "taken".
 * Used in: services/teamService.js (invite, createAgent, updateAgent) and services/profileService.js (updateProfile).
 */
UserSchema.static('phoneTaken', async function phoneTaken(phone, exceptId) {
  const { phoneE164 } = phoneParts(phone)
  if (!phoneE164) return false
  return Boolean(await this.exists({ phoneE164, ...(exceptId && { _id: { $ne: exceptId } }) }))
})

/**
 * Pre-validate hook: keeps userId equal to the email, and the phone parts (calling code, mobile number, E.164) in step with
 * `phone`, whenever either is set or changed. A changed phone also resets phoneVerified, since the proof was for the old number.
 * Runs on every save and create.
 */
UserSchema.pre('validate', function syncIdentity() {
  if (this.email && (this.isNew || this.isModified('email') || !this.userId)) this.userId = this.email
  // A changed email is a different address: the earlier proof does not carry over.
  if (!this.isNew && this.isModified('email')) this.emailVerified = false
  if (!this.isNew && !this.isModified('phone')) return
  Object.assign(this, phoneParts(this.phone))
  if (!this.isNew) this.phoneVerified = false
})

/**
 * Pre-save hook: hashes the password with bcrypt whenever it was set or changed, and records the change for an
 * existing account. JWT `iat` is in whole seconds, so the time is stored one second early: a token issued right
 * after the change (the new sign-in) always stays valid.
 * Runs automatically on save in: services/authService.js (resetPassword) and services/teamService.js (agents).
 */
UserSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return
  this.password = await bcrypt.hash(this.password, constant.passwordSaltRounds)
  if (this.isNew) return
  this.passwordChangedAt = new Date(Date.now() - 1000)
  // Every session of the account is over (the token check would refuse them anyway); keeps the session list honest.
  await AgentSession.updateMany({ user: this._id, revokedAt: null }, { revokedAt: new Date(), revokedReason: 'password_changed' })
})

/**
 * Instance method: checks a plain-text password against the stored hash (needs password selected).
 * Used in: services/authService.js (login).
 */
UserSchema.method('comparePassword', function comparePassword(value) {
  // A pending invited agent has no password hash: nothing can match it.
  if (!this.password) return false
  return bcrypt.compare(value, this.password)
})

/**
 * Instance method: true for a demo account whose access has ended, or that has no end date at all (fail closed: a demo
 * account without an expiry never works). False for every other role.
 * Used in: services/authService.js (authenticate) and middleware/verifyToken.js (findActiveUser).
 */
UserSchema.method('isDemoExpired', function isDemoExpired() {
  return this.role === constant.role.demo && !(this.demoExpiresAt > new Date())
})

/**
 * Instance method: returns the safe user fields sent to the frontend (id, name, email, phone, role, workspace and the
 * profile fields: avatar, signature, notification sound; older accounts get the defaults).
 * Used in: services/authService.js (createSession) and services/profileService.js (getProfile, updateProfile).
 */
UserSchema.method('toSession', function toSession() {
  return {
    id: this.id,
    name: this.name,
    email: this.email,
    phone: this.phone || '',
    userId: this.userId || '',
    emailVerified: Boolean(this.emailVerified),
    phoneVerified: Boolean(this.phoneVerified),
    role: this.role,
    // What this role may do right now (after Roles & Permissions), so the app can hide what the API would refuse.
    permissions: effectivePermissions(this.role),
    // A superadmin always signs in with a code; the others choose.
    mfaEnabled: this.role === constant.role.superAdmin || Boolean(this.mfaEnabled),
    workspace: this.workspace,
    availability: this.availability || constant.availability.online,
    // Demo accounts: when access ends (ms), so the app can say so. Absent for everyone else.
    ...(this.demoExpiresAt && { demoExpiresAt: this.demoExpiresAt.getTime() }),
    avatar: this.avatar || '',
    messageSignature: this.messageSignature || '',
    signatureEnabled: Boolean(this.signatureEnabled),
    notificationSound: {
      enabled: this.notificationSound?.enabled ?? constant.profile.defaultSound.enabled,
      tone: this.notificationSound?.tone ?? constant.profile.defaultSound.tone,
      when: this.notificationSound?.when ?? constant.profile.defaultSound.when,
    },
  }
})

// Used in: middleware/verifyToken.js, services/authService.js, services/profileService.js.
const User = mongoose.model('User', UserSchema)

export default User
