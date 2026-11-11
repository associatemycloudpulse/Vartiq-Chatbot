// AgentSession model ("agentsessions" collection): one row per sign-in of an agent, kept apart from the User document so an
// admin can see an agent's active sessions and end them. The sign-in token carries the row's `sessionId` (`sid` claim); a token whose
// session is revoked, expired or missing stops working at once, even before the token itself expires.
// Imported by services/sessionService.js and models/user.model.js (revokes the sessions when the password changes).
import mongoose from 'mongoose'

/**
 * Schema for one agent sign-in.
 * Used in: this file (AgentSession model below).
 */
const AgentSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Random id of the session, also inside the JWT as `sid`. Never the token itself.
    sessionId: { type: String, required: true, unique: true },
    ip: { type: String, trim: true, maxlength: 64, default: '' },
    userAgent: { type: String, trim: true, maxlength: 300, default: '' },
    // Last request seen on this session (written at most every few minutes, see services/sessionService.js).
    lastSeenAt: { type: Date, default: Date.now },
    // SHA-256 of the current refresh token (the token itself is only ever in the agent's browser) and of the one it replaced, which is kept
    // to notice a refresh token that is used twice (a copied token): see services/sessionService.js (refresh).
    refreshHash: { type: String, index: true, sparse: true, select: false },
    previousRefreshHash: { type: String, index: true, sparse: true, select: false },
    rotatedAt: { type: Date },
    // When the session ends: the refresh token's expiry (moved forward at every refresh). MongoDB deletes the row after this moment (TTL index below).
    expiresAt: { type: Date, required: true },
    // Set when the session was ended early: sign-out, deactivation, password change or an admin. The row stays until it expires.
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, trim: true, maxlength: 40, default: '' },
  },
  { timestamps: true },
)

AgentSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

// Used in: services/sessionService.js, models/user.model.js.
const AgentSession = mongoose.models.AgentSession ?? mongoose.model('AgentSession', AgentSessionSchema)

export default AgentSession
