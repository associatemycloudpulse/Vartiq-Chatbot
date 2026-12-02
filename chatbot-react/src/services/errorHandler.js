// API error helpers: session-expiry detection and readable error messages.
// Imported by: services/axiosInstance.js, store/thunks/createApiThunk.js, main.jsx.
import { isSessionActive } from './session'

// Name of the window event fired when the session expires. Used in: this file (axiosError) and main.jsx (listener that logs out).
export const SESSION_EXPIRED_EVENT = 'chatbot:session-expired'

/**
 * True for a request that was cancelled on purpose (a newer request replaced it, or its page closed): the error a
 * cancelled thunk's unwrap() throws, or axios' own cancel error. Nobody needs to be told about it.
 * Used in: store/thunks/createApiThunk.js, utils/toastMessage.js, helpers/asyncAction.js and the pages that cancel loads.
 */
export const isAbortError = (error) => error?.name === 'AbortError' || error?.code === 'ERR_CANCELED'

/**
 * Axios response-error handler: if a request made while signed in gets 401, fires SESSION_EXPIRED_EVENT; then rethrows the error.
 * Website live chat requests (widget/...) are skipped: their 401 means the visitor's chat ended, not the agent's login.
 * Used in: services/axiosInstance.js (response interceptor).
 */
export const axiosError = (err) => {
  const hadSession = isSessionActive()
  const isWidgetRequest = err.config?.url?.startsWith('widget/')
  if (err.response?.status === 401 && hadSession && !isWidgetRequest) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
  throw err
}

// sessionStorage key that survives the redirect to the sign-in page, so it can say why the person was signed out.
// Used in: this file (rememberSessionExpired, takeSessionExpired).
const SESSION_EXPIRED_FLAG = 'chatbot:session-expired-notice'

/**
 * Remembers that the session just ended on its own, so the sign-in page shows one notice after the redirect.
 * Used in: main.jsx (SESSION_EXPIRED_EVENT listener).
 */
export const rememberSessionExpired = () => {
  try {
    sessionStorage.setItem(SESSION_EXPIRED_FLAG, '1')
  } catch {
    // Storage blocked: the person is still signed out, only the notice is lost.
  }
}

/**
 * True once after rememberSessionExpired (the flag is removed as it is read), so the notice is shown a single time.
 * Used in: App.jsx (shows the 'errors.sessionExpired' warning).
 */
export const takeSessionExpired = () => {
  try {
    const found = sessionStorage.getItem(SESSION_EXPIRED_FLAG) === '1'
    sessionStorage.removeItem(SESSION_EXPIRED_FLAG)
    return found
  } catch {
    return false
  }
}

/**
 * Turns an API/axios error into a message for people: the server's own message when it sent one (validation, forbidden,
 * conflict, rate limit, timeout all come with a translated text), else the translation key (locales/en.json "errors")
 * that fits a timeout, a lost connection or the HTTP status, so a proxy page or an empty 5xx never shows axios' technical
 * text ("Request failed with status code 502"). A plain string (what unwrap() throws) is kept. Any other error is the generic 'common.somethingWrong'.
 * Used in: store/thunks/createApiThunk.js (rejectWithValue payload, later shown in error toasts), reportThunk.js, loginApi.js.
 */
export const getErrorMessage = (err) => {
  // A message a thunk already rejected with (unwrap() throws it as plain text).
  if (typeof err === 'string' && err) return err
  const fromServer = err?.response?.data?.message
  if (typeof fromServer === 'string' && fromServer) return fromServer
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT') return 'errors.timeout'
  if (err?.code === 'ERR_NETWORK') return 'errors.network'
  const status = err?.response?.status
  if (status === 401) return 'errors.sessionExpired'
  if (status === 403) return 'errors.forbidden'
  if (status === 408 || status === 504) return 'errors.timeout'
  if (status === 413) return 'errors.tooLarge'
  if (status === 429) return 'errors.tooManyRequests'
  if (status >= 500) return 'errors.server'
  // A translation key thrown on purpose (services/socket.js 'errors.offline'); other errors are not for people to read.
  if (typeof err?.message === 'string' && /^errors\.\w+$/.test(err.message)) return err.message
  return 'common.somethingWrong'
}
