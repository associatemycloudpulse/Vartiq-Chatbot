// One-time migration: moves the messages that older conversations stored inside their own document into the
// "messages" collection and fills each conversation's summary (messageCount, firstMessage, lastMessage,
// lastPublicMessage, firstReplyAt). Safe to run again: messages keep their _id (already moved ones are skipped), and
// the embedded array is removed from a conversation only after its messages were saved.
// Run with `npm run migrate:messages` (uses MONGO_URI from .env). Imported by tests/messageCollection.test.js.
import { fileURLToPath } from 'url'
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import Message from '../models/message.model.js'

const DUPLICATE_KEY = 11000

/**
 * Message document for the messages collection, from one embedded message of `conversation` (a raw document).
 * Used in: this file (migrateConversation).
 */
const toMessageDoc = (conversation, message) => {
  const doc = {
    _id: message._id,
    conversation: conversation._id,
    sender: message.sender,
    text: message.text,
    isPrivate: Boolean(message.isPrivate),
    source: message.source ?? null,
    createdAt: message.createdAt ?? conversation.createdAt ?? new Date(),
  }
  if (message.author) doc.author = message.author
  if (message.authorId) doc.authorId = message.authorId
  if (message.externalId) doc.externalId = message.externalId
  return doc
}

/**
 * The short copy of a message kept on the conversation (see services/messageService.js).
 * Used in: this file (migrateConversation).
 */
const toSummary = (doc) =>
  doc && {
    sender: doc.sender,
    text: doc.text.slice(0, constant.inboxPaging.summaryLength),
    isPrivate: doc.isPrivate,
    createdAt: doc.createdAt,
  }

/**
 * Moves one conversation's embedded messages to the messages collection and sets its summary fields.
 * Used in: this file (migrateMessages).
 */
const migrateConversation = async (conversations, messages, conversation) => {
  const docs = (conversation.messages ?? []).map((message) => toMessageDoc(conversation, message))
  if (docs.length) {
    try {
      await messages.insertMany(docs, { ordered: false })
    } catch (err) {
      // Messages moved by an earlier (interrupted) run are already there; anything else is a real failure.
      const duplicatesOnly = err.writeErrors?.length && err.writeErrors.every((writeError) => writeError.code === DUPLICATE_KEY)
      if (!duplicatesOnly) throw err
    }
  }

  const ordered = [...docs].sort((a, b) => a.createdAt - b.createdAt)
  const publicOnes = ordered.filter((doc) => !doc.isPrivate)
  const firstReply = publicOnes.find((doc) => doc.sender === constant.messageSender.agent)
  const set = {
    messageCount: docs.length,
    firstMessage: toSummary(ordered[0]) ?? null,
    lastMessage: toSummary(ordered.at(-1)) ?? null,
    lastPublicMessage: toSummary(publicOnes.at(-1)) ?? null,
  }
  if (!conversation.firstReplyAt && firstReply) set.firstReplyAt = firstReply.createdAt
  await conversations.updateOne({ _id: conversation._id }, { $set: set, $unset: { messages: '' } })
  return docs.length
}

/**
 * Migrates every conversation that still has an embedded \`messages\` array. Needs an open Mongoose connection.
 * Returns { conversations, messages } (how many were moved).
 * Used in: this file (command line) and tests/messageCollection.test.js.
 */
export const migrateMessages = async () => {
  const conversations = mongoose.connection.collection('conversations')
  const messages = mongoose.connection.collection('messages')
  await Message.createIndexes()

  const total = { conversations: 0, messages: 0 }
  for await (const conversation of conversations.find({ messages: { $exists: true } })) {
    total.messages += await migrateConversation(conversations, messages, conversation)
    total.conversations += 1
  }
  return total
}

// Command line: connect, migrate, report.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { connectDB, disconnectDB } = await import('../config/db.js')
  await connectDB()
  try {
    const total = await migrateMessages()
    console.log(`Moved ${total.messages} message(s) of ${total.conversations} conversation(s) to the messages collection.`)
  } finally {
    await disconnectDB()
  }
}
