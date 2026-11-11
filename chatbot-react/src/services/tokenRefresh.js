// Keeps an agent signed in: trades the refresh token for a new short-lived access token, once at a time, shortly before the old one
// expires or after a request was refused with 401. The refresh token is an httpOnly cookie (or, in the cross-site setup, the saved token
// sent in the body, see services/authToken.js). The server rotates it at every renewal and refuses an old one.
// Imported by: services/axiosInstance.js, services/socket.js, pages/auth/signIn/loginApi.js, store/thunks/authThunk.js, main.jsx, layouts/AdminLayout.jsx.
import axios from 'axios'
import { pathObj } from './apiPath'
import { SESSION_EXPIRED_EVENT } from './errorHandler'
import { getRefreshToken, setSessionTokens } from './authToken'
import { BASE_URL } from './path'
import { isSessionActive } from './session'

// Renew this long before the token ends, so a request never meets an expired one. Used in: this file (scheduleRenewal).
const RENEW_BEFORE_MS = 60 * 1000
// setTimeout cannot wait longer than about 24.8 days. Used in: this file (scheduleRenewal).
const MAX_TIMER_MS = 2 ** 31 - 1

// A client of its own without the app's interceptors: a renewal that fails must not trigger another renewal.
const plain = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
  timeout: 15 * 1000,
  headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json' },
})

// The renewal in progress (shared by every caller), the timer for the next one and the functions to tell after each one.
let inFlight = null
let timer = null
const listeners = new Set()

/**
 * Calls `callback` after every successful renewal (the agent socket reconnects with the new token). Returns a function that stops it.
 * Used in: services/socket.js.
 */
export const onSessionRenewed = (callback) => {
  listeners.add(callback)
  return () => listeners.delete(callback)
}

/**
 * Asks for the renewal at the right time: shortly before `expiresAt` (ms since 1970). Replaces any earlier timer. Does nothing when
 * the time is unknown. Used in: this file (renew), pages/auth/signIn/loginApi.js (after sign-in), store/thunks/authThunk.js and main.jsx (page load).
 */
export const scheduleRenewal = (expiresAt) => {
  clearTimeout(timer)
  timer = null
  if (!expiresAt) return
  const wait = Math.min(Math.max(expiresAt - Date.now() - RENEW_BEFORE_MS, 5 * 1000), MAX_TIMER_MS)
  timer = setTimeout(async () => {
    if (!isSessionActive()) return
    const outcome = await refreshSession()
    // The server said no (refresh token ended or the account was switched off): the person has to sign in again.
    if (outcome === 'denied') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    // A lost connection is not the end of the session: try again soon.
    else if (outcome === 'error') scheduleRenewal(Date.now() + RENEW_BEFORE_MS + 30 * 1000)
  }, wait)
}

/**
 * Stops the pending renewal (sign-out). Used in: main.jsx and pages/logout/Logout.jsx.
 */
export const cancelRenewal = () => {
  clearTimeout(timer)
  timer = null
}

// One attempt. `retried` is true on the second try, made when another tab renewed first. Used in: this file (refreshSession).
async function renew(retried = false) {
  const used = getRefreshToken()
  try {
    const res = await plain.post(pathObj.REFRESH, used ? { refreshToken: used } : {})
    const data = res.data?.data ?? {}
    setSessionTokens(data)
    scheduleRenewal(data.accessExpiresAt)
    for (const callback of listeners) callback()
    return 'ok'
  } catch (err) {
    if (err.response?.status !== 401) return 'error'
    // Another tab may have renewed a moment earlier and saved a newer refresh token: use that one once.
    const latest = getRefreshToken()
    if (!retried && used && latest && latest !== used) return renew(true)
    return 'denied'
  }
}

/**
 * Renews the session now. Resolves 'ok' (new tokens saved), 'denied' (the server refused: sign in again) or 'error' (no answer: try later).
 * Many callers at once share one request, because the refresh token can be used only once.
 * Used in: services/axiosInstance.js (a 401) and layouts/AdminLayout.jsx (the socket was closed by the server).
 */
export const refreshSession = () => {
  if (!inFlight) {
    inFlight = renew().finally(() => {
      inFlight = null
    })
  }
  return inFlight
}
