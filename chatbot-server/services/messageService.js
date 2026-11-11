// Messages of a conversation (Message model, "messages" collection): saving a message, keeping the conversation's
// summary fields in step, and reading a thread a page at a time.
// Imported by services/conversationService.js, services/widgetService.js, services/messengerService.js,
// services/autoResolveService.js and services/contactService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import Conversation from '../models/conversation.model.js'
import Message from '../models/message.model.js'

/**
 * The short copy of a message stored on the conversation (text cut to the preview length).
 * Used in: this file (applyToSummary).
 */
const toSummary = ({ sender, text, isPrivate, createdAt }) => ({
  sender,
  text: text.slice(0, constant.inboxPaging.summaryLength),
  isPrivate: Boolean(isPrivate),
  createdAt,
})

/**
 * Updates the conversation's summary in memory for a message just created: message count, first / last / last public
 * message.
 * Used in: this file (saveMessage).
 */
const applyToSummary = (conversation, message) => {
  const copy = toSummary(message)
  if (!conversation.messageCount) conversation.firstMessage = copy
  conversation.messageCount = (conversation.messageCount ?? 0) + 1
  conversation.lastMessage = copy
  if (!message.isPrivate) conversation.lastPublicMessage = copy
}

// How many times saveMessage tries when another writer got in first. Used in: this file (saveMessage).
const MAX_ATTEMPTS = 4

// Per conversation, the end of the line of saves waiting their turn. The server runs as ONE process (README, "One process"),
// so a queue in memory is enough to keep two saves of the same conversation from overlapping; the retry below only has
// to cover other writers (status changes, assignment). Used in: this file (inTurn).
const lines = new Map()

/**
 * Runs `task` after every earlier task with the same `key` has finished (whether it worked or failed), and returns its result.
 * Used in: this file (saveMessage).
 */
const inTurn = (key, task) => {
  const run = (lines.get(key) ?? Promise.resolve()).then(task)
  const end = run.catch(() => {})
  lines.set(key, end)
  end.then(() => {
    if (lines.get(key) === end) lines.delete(key)
  })
  return run
}

/**
 * Puts the conversation's stored fields (everything except its id and populated contact) back into the in-memory
 * document, so the save builds on what is stored now (the message count another save just raised, the status a teammate
 * just changed) instead of overwriting it with the values read earlier. A new document has nothing stored yet and is left alone.
 * Used in: this file (saveMessage, before every attempt).
 */
const reloadStoredFields = async (conversation) => {
  if (conversation.isNew) return
  const stored = await Conversation.findById(conversation._id).lean()
  if (!stored) return
  const { _id, __v, contact, ...fields } = stored
  conversation.set(fields)
  // A field the winner removed (e.g. snoozedUntil) is not in `stored`, so clear it here too.
  for (const path of new Set(Object.keys(Conversation.schema.paths).map((key) => key.split('.')[0]))) {
    if (!['_id', '__v', 'contact'].includes(path) && !(path in fields)) conversation.set(path, undefined)
  }
}

/**
 * Saves a message of `conversation` and the conversation itself (its summary plus every change `change` makes) in ONE
 * MongoDB transaction, so the thread and its preview can never disagree: either both are stored or neither is.
 * `change(message)` is optional; put ALL other changes that belong with this message in it (unread, lastMessageAt,
 * status, ...). Saves of one conversation take turns, and each starts from the conversation's stored fields, so `change`
 * (and the message count) is applied to current values. `change` runs again on a retry: a writer outside this queue can
 * still make MongoDB abort the transaction with a transient error, and the save then retries (up to MAX_ATTEMPTS).
 * Returns the saved message. Any other error aborts the transaction and is
 * thrown as it came (a duplicate external message id is still code 11000); the in-memory conversation is then not to be reused.
 * Needs MongoDB as a replica set (Atlas always is; see README "MongoDB").
 * Used in: services/conversationService.js (sendMessage), services/widgetService.js (startChat, sendMessage),
 * services/messengerService.js (receiveMessage), services/autoResolveService.js (closeConversation) and tests/helpers.
 */
export const saveMessage = (conversation, data, change) =>
  inTurn(String(conversation._id), () => saveInTransaction(conversation, data, change))

/**
 * The transaction itself, with its retries. Used in: this file (saveMessage).
 */
const saveInTransaction = async (conversation, data, change) => {
  for (let attempt = 1; ; attempt += 1) {
    const session = await mongoose.startSession()
    try {
      session.startTransaction()
      await reloadStoredFields(conversation)
      const [message] = await Message.create([{ ...data, conversation: conversation._id }], { session })
      applyToSummary(conversation, message)
      change?.(message)
      await conversation.save({ session })
      await session.commitTransaction()
      return message
    } catch (err) {
      await session.abortTransaction().catch(() => {})
      if (attempt < MAX_ATTEMPTS && err.hasErrorLabel?.('TransientTransactionError')) continue
      throw err
    } finally {
      await session.endSession()
    }
  }
}

/**
 * Filter for the messages that sort before the message with id `before` (same time, lower id), or {} for the newest.
 * Used in: this file (listMessages).
 */
const beforeFilter = async (conversationId, before) => {
  if (!before) return {}
  const anchor = await Message.findOne({ _id: before, conversation: conversationId }).select('createdAt')
  if (!anchor) return {}
  return { $or: [{ createdAt: { $lt: anchor.createdAt } }, { createdAt: anchor.createdAt, _id: { $lt: anchor._id } }] }
}

/**
 * One page of a conversation's thread: the newest `limit` messages (older than `before` when given), oldest first,
 * and whether older ones remain. `publicOnly` leaves out private notes (the website visitor's view).
 * Used in: services/conversationService.js (messages) and services/widgetService.js (getChat).
 */
export const listMessages = async (conversationId, { before, limit, publicOnly = false } = {}) => {
  const size = limit ?? constant.inboxPaging.messagePageSize
  const filter = { conversation: conversationId, ...(publicOnly && { isPrivate: { $ne: true } }), ...(await beforeFilter(conversationId, before)) }
  const found = await Message.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(size + 1)
  const hasMore = found.length > size
  return { messages: found.slice(0, size).reverse(), hasMore }
}
