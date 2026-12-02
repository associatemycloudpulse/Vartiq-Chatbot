// Idempotency-Key support for create / save / send endpoints. The React app creates one key when a form or draft is
// opened and sends it with every attempt to submit it (header "Idempotency-Key"; inside the payload for socket actions,
// socket/index.js); the first request with a key runs, and any repeat of it — a double click, a retry after a lost
// response, the same request reaching another server process, a socket send retried over REST — gets the first
// response again (header "Idempotent-Replayed: true") instead of creating a second record.
// State is in MongoDB (models/idempotencyKey.model.js), so it holds across restarts and server processes, unlike the
// in-memory guard in middleware/duplicateGuard.js, which still covers requests sent without a key.
//
// Outcomes for a request with a key:
//   first time                         → runs; a 2xx response is stored for 24 hours
//   repeat while the first still runs  → 409 'common.duplicate_submission'
//   repeat after it succeeded          → the stored response, replayed
//   same key, different request body   → 422 'idempotency.key_reused'
//   first one failed with 4xx          → the key is freed, so the corrected form can be sent with it
//   first one timed out (503) but      → its real result is still recorded when it arrives, and replayed to the retry
//   finished later
//   first one failed with 5xx / crash  → a retry may take over once the lock (LOCK_MS) runs out; until then 409
// The outcome (stored response, or the key freed) is written BEFORE the answer is sent, so an immediate retry always sees it.
// Requests without a key are not affected (older clients, scripts, tests).
// Imported by routes/campaign, channel, contact, conversation, helpCenter, marketing, quickReply, team and widget
// routers (idempotent) and socket/index.js (the helpers).
import crypto from 'crypto'
import { StatusCodes } from 'http-status-codes'
import { count, EVENTS } from '../helpers/metrics.js'
import IdempotencyKey from '../models/idempotencyKey.model.js'
import sendResponse from '../utils/sendResponse.js'
import { callerOf } from './duplicateGuard.js'

// The header the client sends. Used in: this file (idempotent).
const HEADER = 'idempotency-key'
// The shape a key must have (a UUID fits). Used in: this file (isValidKey).
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/
// How long a running request holds its key before a retry may take over: past the 30-second request deadline
// (middleware/requestTimeout.js), with room for a handler that keeps running after it. Used in: this file (claimKey).
const LOCK_MS = 60 * 1000
// How long a finished request's response is kept for replay. Used in: this file (claimKey).
const KEEP_MS = 24 * 60 * 60 * 1000

/**
 * True when `key` is a usable Idempotency-Key. Used in: this file (idempotent) and socket/index.js.
 */
export const isValidKey = (key) => typeof key === 'string' && KEY_PATTERN.test(key)

/**
 * SHA-256 of what makes two requests with one key "the same": the URL params and the validated body. The scope
 * already names the action, so a socket send and its REST retry hash alike.
 * Used in: this file (idempotent) and socket/index.js.
 */
export const hashRequest = (params, body) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify([params ?? {}, body ?? null]))
    .digest('hex')

/**
 * Takes the key for one request. Returns { record } when the request should run, or { reply } to answer instead:
 * { status, body } to replay a stored response, or { status, message } (an i18n key) to refuse.
 * Used in: this file (idempotent) and socket/index.js (runAgentAction).
 */
export const claimKey = async ({ caller, scope, key, requestHash }) => {
  const now = Date.now()
  try {
    const record = await IdempotencyKey.create({
      caller,
      scope,
      key,
      requestHash,
      lockedUntil: new Date(now + LOCK_MS),
      expiresAt: new Date(now + KEEP_MS),
    })
    return { record }
  } catch (err) {
    if (err.code !== 11000) throw err
  }

  // The key was used before: replay, refuse, or take over a request that was lost.
  const existing = await IdempotencyKey.findOne({ caller, scope, key }).lean()
  // Deleted in between (its first request failed with 4xx): treat this one as new.
  if (!existing) return claimKey({ caller, scope, key, requestHash })
  if (existing.requestHash !== requestHash) {
    return { reply: { status: StatusCodes.UNPROCESSABLE_ENTITY, message: 'idempotency.key_reused' } }
  }
  if (existing.status === 'done') return { reply: { status: existing.statusCode, body: existing.response } }

  const record = await IdempotencyKey.findOneAndUpdate(
    { _id: existing._id, status: 'processing', lockedUntil: { $lte: new Date(now) } },
    { lockedUntil: new Date(now + LOCK_MS), expiresAt: new Date(now + KEEP_MS) },
    { returnDocument: 'after' },
  )
  if (record) return { record }
  return { reply: { status: StatusCodes.CONFLICT, message: 'common.duplicate_submission' } }
}

/**
 * True when an outcome has something to write: a 2xx stores the response, a 4xx frees the key. A 5xx (and anything else) writes
 * nothing: the lock runs out by itself. Used in: this file (recordOutcome, idempotent).
 */
const writesOutcome = (statusCode) => (statusCode >= 200 && statusCode < 300) || (statusCode >= 400 && statusCode < 500)

/**
 * Records how a claimed request ended: a 2xx `statusCode` stores `body` (the REST JSON shape) for replay, a 4xx frees
 * the key, a 5xx leaves the lock to run out. Resolves once the write has finished, and never rejects: a failure is only
 * logged. Callers answer the client AFTER it resolves: a client that retries the moment it sees a 4xx (the corrected form,
 * same key) must not meet the old row, and one that retries after a 2xx must find the stored response.
 * Used in: this file (idempotent) and socket/index.js (runAgentAction).
 */
export const recordOutcome = async (record, statusCode, body) => {
  try {
    if (statusCode >= 200 && statusCode < 300) {
      await IdempotencyKey.updateOne({ _id: record._id }, { status: 'done', statusCode, response: body })
    } else if (statusCode >= 400 && statusCode < 500) {
      await IdempotencyKey.deleteOne({ _id: record._id })
    }
  } catch (err) {
    console.error(`[idempotency] could not update a ${record.scope} key: ${err.message}`)
  }
}

/**
 * Returns Express middleware that makes the route idempotent per `scope` (e.g. 'campaign-save'). Mount it after
 * authorize / verifyVisitor (the caller must be known) and yupValidator (equal bodies must hash the same), and before
 * preventDuplicateSubmit.
 * Used in: routes/* (create / save / send routes).
 */
export const idempotent = (scope) => async (req, res, next) => {
  const key = req.get(HEADER)
  if (key === undefined) return next()
  if (!isValidKey(key)) return sendResponse(res, StatusCodes.BAD_REQUEST, null, req.__('idempotency.invalid_key'))

  const { record, reply } = await claimKey({ caller: callerOf(req), scope, key, requestHash: hashRequest(req.params, req.body) })
  if (reply) {
    if (reply.body) {
      count(EVENTS.idempotentReplay)
      res.set('Idempotent-Replayed', 'true')
      return res.status(reply.status).json(reply.body)
    }
    if (reply.status === StatusCodes.CONFLICT) count(EVENTS.duplicateSubmit)
    return sendResponse(res, reply.status, null, req.__(reply.message))
  }

  // The outcome is recorded from the JSON reply (even if the client has gone) and, through res.locals.lateResponse
  // (utils/sendResponse.js), from a result that arrives after the 30-second deadline already answered 503. The reply is sent
  // only AFTER the write finished (2xx / 4xx): otherwise a client that retries at once with a corrected body could reach the
  // server before the old key was freed and be refused with 422. A 5xx writes nothing, so it is sent straight away.
  const json = res.json.bind(res)
  let answered = false
  res.json = (value) => {
    // A second reply to the same request (a late result) is only recorded, never sent again.
    if (answered) return res
    answered = true
    const { statusCode } = res
    if (!writesOutcome(statusCode)) {
      json(value)
      return res
    }
    recordOutcome(record, statusCode, value).then(() => {
      if (!res.headersSent) json(value)
    })
    return res
  }
  res.locals.lateResponse = (statusCode, body) => recordOutcome(record, statusCode, body)
  return next()
}
