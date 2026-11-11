// IdempotencyKey model: one row per Idempotency-Key a client sent to a create / save / send endpoint, so the same
// request arriving again (double click, network retry, a second server process) is answered with the first result
// instead of creating a second record. Rows remove themselves after a day (TTL index on expiresAt).
// Imported by middleware/idempotency.js.
import mongoose from 'mongoose'

/**
 * Schema for one idempotency record.
 * Used in: this file (IdempotencyKey model below).
 */
const IdempotencyKeySchema = new mongoose.Schema({
  // Who sent it: "user:<id>", "visitor:<conversation id>" or "ip:<address>" (middleware/duplicateGuard.js callerOf).
  caller: { type: String, required: true },
  // Which action, e.g. "campaign-save" or "message-send"; the same key may be used once per scope.
  scope: { type: String, required: true },
  // The client's Idempotency-Key header.
  key: { type: String, required: true },
  // SHA-256 of the method, path, params and validated body: the key may not be reused for a different request.
  requestHash: { type: String, required: true },
  // "processing" while the first request runs, "done" once it succeeded.
  status: { type: String, enum: ['processing', 'done'], default: 'processing' },
  // While processing: after this time the request is presumed lost (crash, timeout) and a retry may take over.
  lockedUntil: { type: Date, required: true },
  // Once done: the status code and JSON body that are replayed to a repeat of the request.
  statusCode: { type: Number },
  response: { type: mongoose.Schema.Types.Mixed },
  expiresAt: { type: Date, required: true },
})

// One record per caller + action + key. Two copies of a request racing each other cannot both insert, so only one of
// them runs the handler.
IdempotencyKeySchema.index({ caller: 1, scope: 1, key: 1 }, { unique: true })
// MongoDB deletes a row once its expiresAt has passed.
IdempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

// Used in: middleware/idempotency.js.
const IdempotencyKey = mongoose.model('IdempotencyKey', IdempotencyKeySchema)

export default IdempotencyKey
