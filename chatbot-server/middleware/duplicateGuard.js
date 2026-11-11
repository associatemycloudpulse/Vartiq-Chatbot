// Duplicate-submission protection for sensitive writes (send message, create / delete records, invites, emails).
// The same caller sending the same body to the same endpoint while the first request is still running — or within a
// short cooldown after it succeeded — gets 409 instead of creating a second record. A double click, a repeated Enter
// or a retried form therefore cannot send a message twice, invite someone twice or email two reset codes.
// Different bodies, different callers and unrelated endpoints are never blocked, so concurrent work carries on.
// State is in memory (this API runs as one process, like its Socket.IO server).
// Imported by routes/* (preventDuplicateSubmit) and socket/index.js (claimAction / releaseAction).
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import { count, EVENTS } from '../helpers/metrics.js'
import sendResponse from '../utils/sendResponse.js'

// How long an identical successful request stays blocked after it finished. Long enough for a double click on a
// fast server, short enough that sending the same text again on purpose works. Used in: this file (releaseAction).
const COOLDOWN_MS = 1000

// Keys of actions that are running or cooling down. Used in: this file (claimAction, releaseAction).
const active = new Set()

/**
 * Builds the guard key for one action: who (user id, visitor conversation or IP), what (route / event) and a hash
 * of the validated body. Only the hash is kept, never the body (which may hold a password).
 * Used in: this file (preventDuplicateSubmit) and socket/index.js (send-message over the socket).
 */
export const actionKey = (who, action, body) =>
  `${who}|${action}|${crypto.createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex')}`

/**
 * Marks an action as running. Returns false when the same action is already running or cooling down.
 * Used in: this file (preventDuplicateSubmit) and socket/index.js (runAgentAction).
 */
export const claimAction = (key) => {
  if (active.has(key)) return false
  active.add(key)
  return true
}

/**
 * Frees an action: right away when it failed (so the user can fix the input and retry), after COOLDOWN_MS when it
 * succeeded. Used in: this file (preventDuplicateSubmit) and socket/index.js (runAgentAction).
 */
export const releaseAction = (key, succeeded) => {
  if (!succeeded) {
    active.delete(key)
    return
  }
  setTimeout(() => active.delete(key), COOLDOWN_MS).unref()
}

/**
 * Who is calling: the signed-in user, the website visitor's conversation, or the client IP for signed-out forms.
 * Used in: this file (preventDuplicateSubmit) and middleware/idempotency.js.
 */
export const callerOf = (req) => {
  if (req.user?._id) return `user:${req.user._id}`
  if (req.conversationId) return `visitor:${req.conversationId}`
  return `ip:${req.ip}`
}

/**
 * Express middleware for a sensitive write route. Must run after authorize / verifyVisitor (so the caller is known)
 * and after yupValidator (so equivalent bodies hash the same). Replies 409 'common.duplicate_submission' to a
 * duplicate; otherwise releases the key once the response is sent or the connection closes.
 * Used in: routes/auth, channel, contact, conversation, helpCenter, marketing, quickReply, team, widget and
 * workspace routers.
 */
export const preventDuplicateSubmit = (req, res, next) => {
  const key = actionKey(callerOf(req), `${req.method} ${req.baseUrl}${req.path}`, { params: req.params, body: req.body })
  if (!claimAction(key)) {
    count(EVENTS.duplicateSubmit)
    return sendResponse(res, StatusCodes.CONFLICT, null, req.__('common.duplicate_submission'))
  }
  let released = false
  const release = () => {
    if (released) return
    released = true
    releaseAction(key, res.statusCode < 400)
  }
  res.on('finish', release)
  res.on('close', release)
  next()
}
