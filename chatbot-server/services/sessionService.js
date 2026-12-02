// Agent sessions: a row per sign-in (models/agentSession.model.js) that can be checked on every request, listed and revoked.
// Only agents get one; admin and demo tokens stay plain JWTs. Imported by services/authService.js, services/profileService.js,
// services/teamService.js, controllers/authController.js and middleware/verifyToken.js.
import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import constant from '../helpers/constant.js'
import AgentSession from '../models/agentSession.model.js'
import User from '../models/user.model.js'
import { auditService } from './auditService.js'

// A busy session is not written on every request: lastSeenAt moves at most this often. Used in: this file (isActive).
const TOUCH_EVERY_MS = 5 * 60 * 1000

// Two tabs may ask for a new access token with the same refresh token at the same moment; the second one arrives just after the first
// rotated it. Within this window that is a harmless race and is refused quietly; later, an old refresh token is a copied one and ends the session.
const ROTATION_GRACE_MS = 15 * 1000

// Only the SHA-256 of a refresh token is stored: a leaked database cannot be used to sign in. The token is 48 random bytes, so a plain hash is enough.
const hashToken = (value) => crypto.createHash('sha256').update(value).digest('hex')
const newRefreshToken = () => crypto.randomBytes(48).toString('base64url')
const refreshExpiry = () => new Date(Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000)
// When an access token stops working, in ms since 1970: the browser uses it to renew the token in time.
const expiryOf = (token) => jwt.decode(token).exp * 1000

/**
 * What a client may see of one session (never the session id: it is the secret half of a token).
 * Used in: this file (listActive).
 */
const toClient = (session) => ({
  id: session.id,
  ip: session.ip,
  userAgent: session.userAgent,
  lastSeenAt: session.lastSeenAt,
  createdAt: session.createdAt,
  expiresAt: session.expiresAt,
})

/**
 * Session service methods. Used in: the files listed at the top.
 */
export const sessionService = {
  /**
   * Signs the tokens for `user`. An agent gets a short-lived access token (it names a session row) and a refresh token that renews it (only its
   * hash is stored); everyone else gets the plain long-lived token and no refresh token. Also returns when the access token expires.
   * Used in: services/authService.js (createSession) and services/profileService.js (changePassword).
   */
  issueTokens: async (user, { ip = '', userAgent = '' } = {}) => {
    if (user.role !== constant.role.agent) {
      const token = jwt.sign({ id: user.id }, env.jwtSecret, { expiresIn: env.jwtExpiresIn })
      return { token, accessExpiresAt: expiryOf(token) }
    }
    const sessionId = crypto.randomBytes(24).toString('base64url')
    const token = jwt.sign({ id: user.id, sid: sessionId }, env.jwtSecret, { expiresIn: env.agentAccessExpiresIn })
    const refreshToken = newRefreshToken()
    await AgentSession.create({
      user: user._id,
      sessionId,
      ip: String(ip).slice(0, 64),
      userAgent: String(userAgent).slice(0, 300),
      refreshHash: hashToken(refreshToken),
      expiresAt: refreshExpiry(),
    })
    return { token, refreshToken, accessExpiresAt: expiryOf(token) }
  },

  /**
   * Trades a refresh token for a new access token and a new refresh token (rotation): the old refresh token stops working at once.
   * Returns null (the caller answers 401, always the same message) when the token is unknown, expired, revoked, already used, or its
   * account is no longer an active agent. A token that was already rotated away, used again after the grace window, means it was copied:
   * the whole session ends. Used in: controllers/authController.js (refresh).
   */
  refresh: async (rawToken, { ip = '', userAgent = '' } = {}) => {
    if (typeof rawToken !== 'string' || rawToken.length < 20 || rawToken.length > 200) return null
    const hash = hashToken(rawToken)
    const now = new Date()
    const session = await AgentSession.findOne({ refreshHash: hash }).select('+refreshHash')
    if (!session) {
      const reused = await AgentSession.findOne({ previousRefreshHash: hash })
      if (reused && !reused.revokedAt && reused.rotatedAt && now - reused.rotatedAt > ROTATION_GRACE_MS) {
        await sessionService.revoke(reused.sessionId, 'refresh_reuse')
        const owner = await User.findById(reused.user).select('email')
        await auditService.record({ action: 'auth.refresh_reuse', actorLabel: owner?.email ?? 'unknown', target: { type: 'user', id: reused.user, label: owner?.email }, meta: { sessionEnded: true }, ip })
      }
      return null
    }
    if (session.revokedAt || session.expiresAt <= now) return null
    const user = await User.findById(session.user).select('-avatar')
    if (user?.status !== constant.userStatus.active || user.role !== constant.role.agent || user.isDemoExpired()) {
      // A deactivated or changed account cannot renew: end the session so nothing about it stays usable.
      await sessionService.revoke(session.sessionId, 'account_inactive')
      return null
    }
    const refreshToken = newRefreshToken()
    // Only one of two simultaneous requests with the same token can match here; the other gets null.
    const rotated = await AgentSession.findOneAndUpdate(
      { _id: session._id, refreshHash: hash, revokedAt: null },
      { refreshHash: hashToken(refreshToken), previousRefreshHash: hash, rotatedAt: now, expiresAt: refreshExpiry(), lastSeenAt: now, ip: String(ip).slice(0, 64), userAgent: String(userAgent).slice(0, 300) },
    )
    if (!rotated) return null
    const token = jwt.sign({ id: user.id, sid: session.sessionId }, env.jwtSecret, { expiresIn: env.agentAccessExpiresIn })
    return { token, refreshToken, accessExpiresAt: expiryOf(token), user }
  },

  /**
   * Whether the session of a token is still usable for this user: it exists, belongs to them, is not revoked and has not expired.
   * Also moves lastSeenAt forward now and then. Used in: middleware/verifyToken.js (findActiveUser).
   */
  isActive: async (sessionId, userId) => {
    const now = new Date()
    const session = await AgentSession.findOne({ sessionId, user: userId, revokedAt: null, expiresAt: { $gt: now } }).select('lastSeenAt')
    if (!session) return false
    if (now - session.lastSeenAt > TOUCH_EVERY_MS) await AgentSession.updateOne({ _id: session._id }, { lastSeenAt: now })
    return true
  },

  /**
   * Ends one session (sign-out). A no-op for an unknown or already ended id.
   * Used in: controllers/authController.js (logout).
   */
  revoke: (sessionId, reason = 'logout') =>
    AgentSession.updateOne({ sessionId, revokedAt: null }, { revokedAt: new Date(), revokedReason: reason }),

  /**
   * Ends every live session of a user; returns how many were ended.
   * Used in: services/teamService.js (deactivate, revokeSessions) and models/user.model.js (password change).
   */
  revokeAll: async (userId, reason = 'revoked') => {
    const { modifiedCount } = await AgentSession.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date(), revokedReason: reason })
    return modifiedCount
  },

  /**
   * The live (not revoked, not expired) sessions of a user, newest sign-in first.
   * Used in: services/teamService.js (listSessions).
   */
  listActive: async (userId) => {
    const sessions = await AgentSession.find({ user: userId, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 })
    return sessions.map(toClient)
  },
}
