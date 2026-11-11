// Cursors for paged lists: the sort values of the last row a client received, so the next request continues right after
// it ("keyset" paging) instead of counting rows with skip(offset), which re-reads every earlier row and shifts when rows
// are added. A cursor is opaque to the client: it sends back the `nextCursor` it was given, as `before`.
// Imported by services/conversationService.js, services/contactService.js and services/marketingService.js.
import { StatusCodes } from 'http-status-codes'
import mongoose from 'mongoose'
import helper from './helper.js'

/**
 * Turns the sort values of a row (numbers and an id string) into a URL-safe cursor text.
 * Used in: services/conversationService.js (list), services/contactService.js (list).
 */
export const encodeCursor = (parts) => Buffer.from(JSON.stringify(parts)).toString('base64url')

/**
 * Reads a cursor made by encodeCursor. `shape` lists what each part must be, in order: 'int' (a whole number) or 'id'
 * (a MongoDB id). Returns the parts with ids as ObjectId; throws 400 'common.invalid_cursor' for anything else
 * (a made-up or damaged cursor must never reach the database as a query).
 * Used in: services/conversationService.js (list), services/contactService.js (list).
 */
export const decodeCursor = (text, shape) => {
  let parts
  try {
    parts = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'))
  } catch {
    parts = null
  }
  const valid =
    Array.isArray(parts) &&
    parts.length === shape.length &&
    parts.every((part, index) =>
      shape[index] === 'int' ? Number.isSafeInteger(part) : typeof part === 'string' && /^[0-9a-f]{24}$/i.test(part),
    )
  if (!valid) throw helper.httpError(StatusCodes.BAD_REQUEST, 'common.invalid_cursor')
  return parts.map((part, index) => (shape[index] === 'id' ? new mongoose.Types.ObjectId(part) : part))
}
