// Shared axios client for the real backend (chatbot-server): base URL, JSON headers, sign-in cookie and 401 handling.
// Imported by: services/httpServices.js.
import axios from 'axios'
import { VISITOR_TOKEN } from 'utils/constants/constants'
import { axiosError } from './errorHandler'
import { getAuthToken } from './authToken'
import { isSessionActive } from './session'
import { refreshSession } from './tokenRefresh'
import { BASE_URL } from './path'

// Axios client pointed at VITE_API_BASE_URL. Used in: services/httpServices.js (apiGet/apiPost/apiPut/apiDelete).
const axiosInstance = axios.create({
  baseURL: BASE_URL,
  // Gives up after 35 s, a little after the server's own 30 s deadline (chatbot-server middleware/requestTimeout.js), so a
  // stalled connection still fails and its button is enabled again instead of spinning forever.
  timeout: 35 * 1000,
  // Sends the httpOnly sign-in cookie to the API (the server allows credentials for this app's origin).
  withCredentials: true,
  headers: {
    // Proves to the server that a data-changing request came from this app and not from another website (CSRF guard).
    'X-Requested-With': 'XMLHttpRequest',
    'Content-Type': 'application/json',
    // Ask intermediaries/browsers not to serve a cached 304 for dynamic API GETs.
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache',
  },
})

/**
 * Request interceptor: adds "X-Visitor-Token" for the website live chat (saved by store/thunks/homeThunk.js). The
 * signed-in user needs nothing here: the browser attaches the sign-in cookie itself.
 * Used in: this file (runs automatically before every axiosInstance request).
 */
axiosInstance.interceptors.request.use((config) => {
  const visitorToken = localStorage.getItem(VISITOR_TOKEN)
  if (visitorToken) config.headers['X-Visitor-Token'] = visitorToken
  // Cross-site setup only: the token saved at login (services/authToken.js); empty when the sign-in cookie does the job.
  const authToken = getAuthToken()
  if (authToken) config.headers.Authorization = `Bearer ${authToken}`
  // Drop conditional validators so Express never answers with 304 Not Modified.
  delete config.headers['If-None-Match']
  delete config.headers['If-Modified-Since']
  return config
})

// Response interceptor: pass successes through, send errors to axiosError (services/errorHandler.js) for 401 handling.
// A request refused with 401 while signed in first tries to renew the session (services/tokenRefresh.js) and is sent once more with the new
// token. Only when the server refuses the renewal too is the session over. Sign-in, the renewal itself and the website live chat are not retried.
const NOT_RENEWED = ['auth/refresh', 'auth/admin/login', 'auth/agent/login', 'auth/customer/login']
axiosInstance.interceptors.response.use(
  (res) => res,
  async (err) => {
    const { config } = err
    const retryable = err.response?.status === 401 && config && !config._renewed && isSessionActive() && !config.url?.startsWith('widget/') && !NOT_RENEWED.includes(config.url)
    if (!retryable) return axiosError(err)
    config._renewed = true
    const outcome = await refreshSession()
    if (outcome === 'ok') return axiosInstance(config)
    // No answer from the server is not a sign-out: the person keeps the page and the request fails like any network error.
    if (outcome === 'error') throw err
    return axiosError(err)
  },
)

export { axiosInstance }
