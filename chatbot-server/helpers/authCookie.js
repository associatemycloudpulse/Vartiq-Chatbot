// The browser's sign-in lives in an httpOnly cookie, so a script injected into the page (XSS) cannot read the token.
// The token is never put in a JSON reply (login, password change), so the page cannot read or store it. A request may
// still send a token as "Authorization: Bearer" (the tests and server-side scripts mint one with helper.generateAuthToken).
// Cookie rules come from config/env.js (COOKIE_SAMESITE, COOKIE_SECURE).
// Imported by controllers/authController.js, middleware/verifyToken.js, middleware/csrfGuard.js and socket/index.js.
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

// Name of the sign-in cookie (the short-lived access token). Used in: this file, middleware/csrfGuard.js.
export const AUTH_COOKIE = 'chatbot_session'
// Name of the refresh-token cookie (agents only). Only sent to the auth routes, never with an ordinary API request.
export const REFRESH_COOKIE = 'chatbot_refresh'
const REFRESH_PATH = '/v1/auth'

/**
 * Options shared by setting and clearing the cookie (the browser only clears a cookie that has the same ones).
 * Used in: this file (setAuthCookie, clearAuthCookie).
 */
const baseOptions = () => ({ httpOnly: true, secure: env.cookie.secure, sameSite: env.cookie.sameSite, path: '/' })

/**
 * Value of the cookie `name` in a raw Cookie header, or null.
 * Used in: this file (readAuthCookie) and socket/index.js (the handshake carries a raw Cookie header).
 */
export const readCookie = (header, name) => {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim())
      } catch {
        return null
      }
    }
  }
  return null
}

/**
 * The sign-in token in the request's cookie, or null.
 * Used in: middleware/verifyToken.js, middleware/csrfGuard.js.
 */
export const readAuthCookie = (req) => readCookie(req.headers?.cookie, AUTH_COOKIE)

/**
 * Saves the sign-in token in the cookie for as long as the token itself is valid.
 * Used in: controllers/authController.js (login).
 */
export const setAuthCookie = (res, token) => {
  const { exp } = jwt.decode(token) ?? {}
  res.cookie(AUTH_COOKIE, token, { ...baseOptions(), ...(exp && { maxAge: Math.max(0, exp * 1000 - Date.now()) }) })
}

/**
 * The refresh token in the request's cookie, or null. Used in: middleware/csrfGuard.js and controllers/authController.js.
 */
export const readRefreshCookie = (req) => readCookie(req.headers?.cookie, REFRESH_COOKIE)

/**
 * Saves the refresh token in an httpOnly cookie that the browser only sends to /v1/auth/* and that lasts REFRESH_TOKEN_DAYS.
 * Used in: this file (setSessionCookies).
 */
export const setRefreshCookie = (res, token) => {
  res.cookie(REFRESH_COOKIE, token, { ...baseOptions(), path: REFRESH_PATH, maxAge: env.refreshTokenDays * 24 * 60 * 60 * 1000 })
}

/**
 * Removes the refresh cookie. Used in: controllers/authController.js (logout, a refused refresh).
 */
export const clearRefreshCookie = (res) => {
  res.clearCookie(REFRESH_COOKIE, { ...baseOptions(), path: REFRESH_PATH })
}

/**
 * Puts a sign-in's tokens in their cookies: the access token always, the refresh token when the account has one (agents).
 * Used in: controllers/authController.js and controllers/profileController.js.
 */
export const setSessionCookies = (res, { token, refreshToken }) => {
  setAuthCookie(res, token)
  if (refreshToken) setRefreshCookie(res, refreshToken)
}

/**
 * What a sign-in reply adds to its JSON. When the browser cannot keep the cookies (web app and API on different sites, env.tokenInBody) the
 * tokens go in the body too, so the app can send them itself; otherwise only the expiry time, which is not a secret, so the app can renew in time.
 * Used in: controllers/authController.js and controllers/profileController.js.
 */
export const tokensForBody = ({ token, refreshToken, accessExpiresAt }) => ({
  accessExpiresAt,
  ...(env.tokenInBody && { token, ...(refreshToken && { refreshToken }) }),
})

/**
 * Removes the sign-in cookie.
 * Used in: controllers/authController.js (logout).
 */
export const clearAuthCookie = (res) => {
  res.clearCookie(AUTH_COOKIE, baseOptions())
}
