// JWT auth middleware: `verifyToken` (login required) and `optionalToken` (login optional).
// Imported by every router in routes/* except routes/marketing/marketingRouter.js.
import jwt from 'jsonwebtoken'
import { StatusCodes } from 'http-status-codes'
import { env } from '../config/env.js'
import { readAuthCookie } from '../helpers/authCookie.js'
import constant from '../helpers/constant.js'
import User from '../models/user.model.js'
import { sessionService } from '../services/sessionService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Reads the token from an `Authorization: Bearer <token>` header (API clients), else from the httpOnly sign-in cookie
 * (the browser app); returns null if neither is present. The cookie is only trusted for requests that passed
 * middleware/csrfGuard.js.
 * Used in: this file (verifyToken and optionalToken).
 */
const readToken = (req) => {
  const header = req.headers?.authorization ?? ''
  if (header.startsWith('Bearer ')) return header.slice(7).trim()
  return readAuthCookie(req)
}

/**
 * Verifies the JWT and loads its user; returns the user only if their status is active and the token was issued after
 * their latest password change, else null. The profile picture (a large data URL) is left out of this query because it
 * runs on every request; routes that return it load it with `loadAvatar`. Roles are read as stored: older capitalised
 * roles are rewritten once by `npm run migrate:roles`, not here.
 * Throws if the token is invalid or expired. Used in: this file (verifyToken and optionalToken) and socket/index.js (agent socket login and every socket action).
 */
export const findActiveUser = async (token) => {
  const payload = jwt.verify(token, env.jwtSecret)
  const user = await User.findById(payload.id).select('-avatar')
  if (user?.status !== constant.userStatus.active) return null
  // A demo account stops working the moment its access ends, even with a token that is still valid.
  if (user.isDemoExpired()) return null
  // A token from before the latest password change belongs to a session that has been signed out.
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) return null
  // An agent's token names a session (`sid`): a revoked, expired or unknown session ends the token. Older tokens without one stay valid until they expire.
  if (payload.sid && !(await sessionService.isActive(payload.sid, user._id))) return null
  return user
}

/**
 * Middleware for protected routes: rejects with 401 unless a valid token for an active user is sent,
 * otherwise puts the user document on `req.user`.
 * Used in: routes/auth/authRouter.js (logout), routes/profile/profileRouter.js, routes/conversation/conversationRouter.js,
 * routes/contact/contactRouter.js and routes/helpCenter/helpCenterRouter.js (save/status).
 */
const verifyToken = async (req, res, next) => {
  const token = readToken(req)
  if (!token) return sendResponse(res, StatusCodes.UNAUTHORIZED, null, req.__('auth.token_missing'))

  try {
    const user = await findActiveUser(token)
    if (!user) return sendResponse(res, StatusCodes.UNAUTHORIZED, null, req.__('auth.token_invalid'))
    req.user = user
    // The session of this request (agents only), used by logout. The token was verified just above.
    req.sessionId = jwt.decode(token)?.sid
    next()
  } catch (err) {
    const key = err.name === 'TokenExpiredError' ? 'auth.token_expired' : 'auth.token_invalid'
    sendResponse(res, StatusCodes.UNAUTHORIZED, null, req.__(key))
  }
}

/**
 * Middleware for public routes that behave differently for signed-in users: sets `req.user` when a valid
 * token is sent (null otherwise) and never blocks the request.
 * Used in: routes/helpCenter/helpCenterRouter.js (GET /v1/help-center/articles, signed-in users also see drafts).
 */
export const optionalToken = async (req, res, next) => {
  const token = readToken(req)
  if (token) {
    try {
      req.user = await findActiveUser(token)
    } catch {
      req.user = null
    }
  }
  next()
}

/**
 * Middleware for the routes that return the user's profile picture (GET /v1/auth/me and every /v1/profile route): replaces
 * `req.user` with the full document, avatar included. Run it after verifyToken / authorize.
 * Used in: routes/auth/authRouter.js (me) and routes/profile/profileRouter.js.
 */
export const loadAvatar = async (req, res, next) => {
  try {
    req.user = (await User.findById(req.user._id)) ?? req.user
    next()
  } catch (err) {
    next(err)
  }
}

export default verifyToken
