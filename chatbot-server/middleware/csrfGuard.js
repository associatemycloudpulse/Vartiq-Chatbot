// Cross-site request forgery guard for the sign-in cookie. A browser sends the cookie on any request to this API, even
// one started by another website, so a request that changes data and relies only on the cookie must prove it came from
// our own page: it must carry "X-Requested-With: XMLHttpRequest" (a header another origin cannot add without a CORS
// preflight, which the origin allow-list refuses) and, when the browser says where it came from, an allowed Origin.
// Requests that send the token in an Authorization header (API clients, tests) are not affected: a forged page cannot
// add that header either. Reading data (GET) is never changed by a request, so it is not checked.
// Imported by routes/index.js (after the operator-key check, before every router).
import { StatusCodes } from 'http-status-codes'
import { readAuthCookie, readRefreshCookie } from '../helpers/authCookie.js'
import { isAllowedOrigin } from '../helpers/origin.js'
import sendResponse from '../utils/sendResponse.js'

// Methods that only read. Used in: this file (csrfGuard).
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Express middleware: answers 403 'auth.csrf_blocked' to a cookie-authenticated request that changes data but does not
 * come from an allowed page.
 * Used in: routes/index.js.
 */
const csrfGuard = (req, res, next) => {
  const usesCookie = Boolean(readAuthCookie(req) || readRefreshCookie(req)) && !req.headers.authorization
  if (!usesCookie || SAFE_METHODS.has(req.method)) return next()
  const fromOurPage = req.get('x-requested-with') === 'XMLHttpRequest' && isAllowedOrigin(req.headers.origin)
  if (fromOurPage) return next()
  return sendResponse(res, StatusCodes.FORBIDDEN, null, req.__('auth.csrf_blocked'))
}

export default csrfGuard
