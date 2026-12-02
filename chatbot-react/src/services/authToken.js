// Sign-in tokens kept by the app. The httpOnly cookies do the work whenever the browser allows them; this file only holds what the cookies cannot:
//  - the time the access token expires (not a secret), so the app renews it in time, and
//  - in the cross-site setup (TOKEN_IN_BODY, on by default when the cookie is SameSite=None; for example two *.onrender.com addresses, where the
//    browser may block the cookies) the access token and the refresh token, sent as "Authorization: Bearer" and in the refresh request body.
// Imported by: services/axiosInstance.js, services/tokenRefresh.js, services/socket.js, pages/auth/signIn/loginApi.js, pages/logout/Logout.jsx, main.jsx.

const KEY = 'chatbot-ai-auth-token'
const REFRESH_KEY = 'chatbot-ai-refresh-token'
const EXPIRES_KEY = 'chatbot-ai-access-expires'

// localStorage that never throws (storage can be blocked). Used in: this file.
const read = (key) => {
  try {
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}
const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, String(value))
    else localStorage.removeItem(key)
  } catch {
    // Storage blocked: the cookies (if the browser allows them) still work.
  }
}

/**
 * The saved access token, or '' when there is none. Used in: services/axiosInstance.js (request interceptor) and services/socket.js (agent socket handshake).
 */
export const getAuthToken = () => read(KEY)

/**
 * The saved refresh token (cross-site setup only), or ''. Used in: services/tokenRefresh.js.
 */
export const getRefreshToken = () => read(REFRESH_KEY)

/**
 * When the access token expires, in ms since 1970, or 0 when unknown. Used in: services/tokenRefresh.js and main.jsx.
 */
export const getAccessExpiresAt = () => Number(read(EXPIRES_KEY)) || 0

/**
 * Saves what a sign-in or renewal reply carries: { token, refreshToken, accessExpiresAt }; a missing part is left as it was.
 * Used in: pages/auth/signIn/loginApi.js, services/tokenRefresh.js and store/thunks/authThunk.js (changePassword).
 */
export const setSessionTokens = ({ token, refreshToken, accessExpiresAt } = {}) => {
  if (token) write(KEY, token)
  if (refreshToken) write(REFRESH_KEY, refreshToken)
  if (accessExpiresAt) write(EXPIRES_KEY, accessExpiresAt)
}

/**
 * Forgets every saved token on logout or when the session ends. Used in: pages/logout/Logout.jsx, main.jsx and pages/auth/signIn/loginApi.js.
 */
export const clearAuthToken = () => {
  write(KEY, '')
  write(REFRESH_KEY, '')
  write(EXPIRES_KEY, '')
}
