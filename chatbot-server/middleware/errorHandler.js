// Final Express middleware: 404 for unknown routes and a central error handler for thrown errors. Also the one place that
// writes technical error details to the log, with secrets removed (see redactSecrets).
// Imported by app.js (registered after all routers; the process-level handlers use redactSecrets too).
import { randomUUID } from 'node:crypto'
import { StatusCodes } from 'http-status-codes'
import { count, EVENTS } from '../helpers/metrics.js'
import sendResponse from '../utils/sendResponse.js'

// Text that must never reach a log file: values after token / password / secret / key names, bearer tokens and the
// user:password part of a database address. The bearer rule comes first: "Authorization: Bearer <jwt>" would otherwise
// lose only the word "Bearer" to the named rule. Used in: this file (redactSecrets).
const SECRET_PATTERNS = [
  [/Bearer\s+[\w.~+/=-]+/gi, 'Bearer [redacted]'],
  [/((?:access_token|token|password|passwd|secret|api[_-]?key|authorization|app_secret)["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi, '$1[redacted]'],
  [/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, '$1[redacted]@'],
]

/**
 * Returns `text` with secrets blanked out ('access_token=abc' -> 'access_token=[redacted]'), so an error that carries a
 * request URL, a header or a connection string can be logged safely.
 * Used in: this file (logError), app.js (process-level error handlers).
 */
export const redactSecrets = (text) => SECRET_PATTERNS.reduce((safe, [pattern, replacement]) => safe.replace(pattern, replacement), String(text))

/**
 * Writes one unexpected failure to the log: an id, the method, the path (without the query string, which can hold
 * tokens), the status, the signed-in user's id and the stack, all passed through redactSecrets. Never logs the request
 * body, headers or cookies. Returns the id, which is also sent to the client as 'X-Error-Id' so a report can be matched
 * to its log line.
 * Used in: this file (errorHandler, for 5xx errors the server did not raise on purpose).
 */
export const logError = (err, req, status) => {
  const id = randomUUID().slice(0, 8)
  const where = `${req.method} ${(req.originalUrl ?? req.url ?? '').split('?')[0]}`
  const cause = err.cause?.message ? `\ncaused by: ${err.cause.message}` : ''
  console.error(redactSecrets(`[error ${id}] ${where} -> ${status} user=${req.user?._id ?? '-'}\n${err.stack ?? err}${cause}`))
  return id
}

/**
 * Replies 404 for any request that did not match a route.
 * Used in: app.js (app.use(notFound) after the /v1 routers).
 */
export const notFound = (req, res) => {
  sendResponse(res, StatusCodes.NOT_FOUND, null, req.__('common.route_not_found'))
}

/**
 * Turns any error thrown in routes/services into a JSON reply: bad ObjectId (400), duplicate key (409),
 * Mongoose validation (400), invalid JSON (400), errors from helper.httpError (their own status + i18n message), else 500.
 * Used in: app.js (app.use(errorHandler), the last middleware).
 */
// Express only treats middleware with four arguments as an error handler, so `next` must stay.
export const errorHandler = (err, req, res, next) => {
  // A late error after the response went out (request timed out first): nothing left to answer.
  if (res.headersSent) return
  if (err.name === 'CastError') return sendResponse(res, StatusCodes.BAD_REQUEST, null, req.__('common.invalid_id'))
  if (err.code === 11000) {
    count(EVENTS.duplicateKey)
    return sendResponse(res, StatusCodes.CONFLICT, null, req.__('common.duplicate'))
  }
  if (err.name === 'ValidationError') {
    const first = Object.values(err.errors)[0]
    return sendResponse(res, StatusCodes.BAD_REQUEST, null, first?.message ?? err.message)
  }
  if (err.type === 'entity.parse.failed') return sendResponse(res, StatusCodes.BAD_REQUEST, null, 'Request body is not valid JSON.')
  if (err.type === 'entity.too.large') return sendResponse(res, StatusCodes.REQUEST_TOO_LONG, null, req.__('common.payload_too_large'))

  const status = err.status ?? err.statusCode ?? StatusCodes.INTERNAL_SERVER_ERROR
  // Unexpected failures are logged and answered generically; an error raised with helper.httpError keeps its own message.
  if (status >= 500 && !err.expose) res.setHeader('X-Error-Id', logError(err, req, status))
  const message = status >= 500 && !err.expose ? req.__('common.something_went_wrong') : req.__(err.message, err.params)
  sendResponse(res, status, null, message)
}
