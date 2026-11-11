// Response deadline for API requests: a request still unanswered after `ms` gets a 503 JSON reply instead of leaving
// the browser waiting (slow database, SMTP or Meta call). Whatever the handler sends later is dropped by
// utils/sendResponse.js and middleware/errorHandler.js, which skip responses that were already sent.
// Imported by app.js.
import { StatusCodes } from 'http-status-codes'
import { count, EVENTS } from '../helpers/metrics.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Returns middleware that answers 503 'common.request_timeout' when no response was sent within `ms` milliseconds.
 * Used in: app.js (before the /v1 routers).
 */
const requestTimeout = (ms) => (req, res, next) => {
  const timer = setTimeout(() => {
    if (res.headersSent) return
    count(EVENTS.requestTimeout)
    sendResponse(res, StatusCodes.SERVICE_UNAVAILABLE, null, req.__('common.request_timeout'))
  }, ms)
  const clear = () => clearTimeout(timer)
  res.on('finish', clear)
  res.on('close', clear)
  next()
}

export default requestTimeout
