// Refuses a request whose body, query or URL parameters hold a key with a "$" in it (such as {"$ne": null} or
// "email[$gt]"), the shape of a MongoDB operator-injection attempt. Every route also validates its input with yup
// (which already rejects an object where text is expected); this is a second, cheap barrier in front of all of them.
// express-mongo-sanitize is not used: it assigns to req.query, which Express 5 does not allow.
// Imported by routes/index.js (first in the list, so the API and the tests mount it the same way).
import { StatusCodes } from 'http-status-codes'
import sendResponse from '../utils/sendResponse.js'

// Deeper than any real request body; anything nested further is refused. Used in: this file (hasOperatorKey).
const MAX_DEPTH = 20

/**
 * True when `value` (or anything inside it) has a key containing "$", or is nested absurdly deep.
 * Used in: this file (rejectOperatorKeys).
 */
const hasOperatorKey = (value, depth = 0) => {
  if (!value || typeof value !== 'object') return false
  if (depth > MAX_DEPTH) return true
  return Object.entries(value).some(([key, inner]) => key.includes('$') || hasOperatorKey(inner, depth + 1))
}

/**
 * Express middleware: answers 400 'common.invalid_input' for a request with an operator-looking key.
 * Used in: routes/index.js.
 */
const rejectOperatorKeys = (req, res, next) => {
  if ([req.body, req.query, req.params].some((part) => hasOperatorKey(part))) {
    return sendResponse(res, StatusCodes.BAD_REQUEST, null, req.__('common.invalid_input'))
  }
  return next()
}

export default rejectOperatorKeys
