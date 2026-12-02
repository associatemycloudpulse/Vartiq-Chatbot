// Express middleware factory that validates request data against a yup schema from validations/schemas.js.
// Imported by every router in routes/*.
import { StatusCodes } from 'http-status-codes'
import sendResponse from '../utils/sendResponse.js'

/**
 * Returns middleware that validates `req[whereValid]` (default `req.body`) with `schema`, strips unknown fields
 * and replaces req.body with the cleaned value (or sets req.validated for other sources). Replies 400 with the first error.
 * Used in: routes/auth/authRouter.js, routes/profile/profileRouter.js, routes/marketing/marketingRouter.js,
 * routes/conversation/conversationRouter.js, routes/contact/contactRouter.js, routes/helpCenter/helpCenterRouter.js.
 */
const yupValidator = (schema, whereValid = 'body') => async (req, res, next) => {
  try {
    const value = await schema.validate(req[whereValid] ?? {}, { abortEarly: false, stripUnknown: true })
    if (whereValid === 'body') req.body = value
    else req.validated = value
    next()
  } catch (error) {
    sendResponse(res, StatusCodes.BAD_REQUEST, null, error.errors?.[0] ?? error.message)
  }
}

export default yupValidator
