// Role-based access control (RBAC) for dashboard APIs. Every role has a fixed list of permissions
// (constant.rolePermissions) and every protected route names the permission it needs via `authorize`.
// Role is always re-checked from the DB user on req.user (never trusted from the JWT alone), so URL
// guessing or forged API calls cannot bypass it. No/invalid login -> 401, signed in without permission -> 403.
// Imported by the dashboard routers, controllers/helpCenterController.js and socket/index.js.
import { StatusCodes } from 'http-status-codes'
import { effectivePermissions, refreshRestrictions } from '../helpers/rolePermissions.js'
import sendResponse from '../utils/sendResponse.js'
import verifyToken from './verifyToken.js'

/**
 * Permissions granted to a role (its built-in list minus what Roles & Permissions restricted); an unknown role gets none.
 * Used in: this file (hasPermission).
 */
const permissionsFor = (role) => effectivePermissions(role)

/**
 * True when the user's role grants the permission.
 * Used in: this file (requirePermission), controllers/helpCenterController.js and socket/index.js.
 */
export const hasPermission = (user, permission) => Boolean(user?.role && permissionsFor(user.role).includes(permission))

/**
 * Middleware factory: 401 when no signed-in user is on the request, 403 unless req.user has every given
 * permission. Must run after verifyToken so req.user is set (or use `authorize`).
 * Used in: this file (authorize).
 */
const requirePermission = (...permissions) => (req, res, next) => {
  if (!req.user) return sendResponse(res, StatusCodes.UNAUTHORIZED, null, req.__('auth.token_missing'))
  if (!permissions.every((p) => hasPermission(req.user, p))) {
    return sendResponse(res, StatusCodes.FORBIDDEN, null, req.__('auth.forbidden'))
  }
  return next()
}

/**
 * Combined gate for every protected dashboard API:
 * 1) a valid sign-in for an active user: the httpOnly session cookie (the browser app) or a Bearer JWT (API clients); 401
 *    otherwise, from verifyToken
 * 2) the user's role grants every given permission (403 otherwise)
 *
 * Used in: agent, channel, contact, conversation, help-center (write), profile and team routers.
 */
export const authorize = (...permissions) => {
  const check = requirePermission(...permissions)
  return (req, res, next) =>
    verifyToken(req, res, async () => {
      await refreshRestrictions()
      check(req, res, next)
    })
}
