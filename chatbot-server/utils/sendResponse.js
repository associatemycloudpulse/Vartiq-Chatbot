// Shared JSON response helper: every API reply uses the same { success, message, data } shape.
// Imported by app.js, all controllers/*, middleware/* and validations/yupValidator.js.

/**
 * Sends a JSON response with the given HTTP status; `success` is true for 2xx codes. When a response was already sent
 * (e.g. middleware/requestTimeout.js answered 503 before a slow handler finished) nothing is sent, but the late result
 * is passed to res.locals.lateResponse if a middleware asked for it (middleware/idempotency.js).
 * Used in: app.js (GET /health), every controller in controllers/*, middleware/verifyToken.js,
 * middleware/rateLimiter.js, middleware/errorHandler.js and validations/yupValidator.js.
 */
const sendResponse = (res, statusCode, data, message) => {
  const body = {
    success: statusCode >= 200 && statusCode < 300,
    message,
    data,
  }
  if (res.headersSent) {
    res.locals?.lateResponse?.(statusCode, body)
    return
  }
  res.status(statusCode).json(body)
}

export default sendResponse
