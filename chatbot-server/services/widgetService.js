// Website live chat (visitor side): start a chat, reload it after a refresh and send messages to the support team.
// Messages are saved in the messages collection and pushed live to agents; replies come only from agents in the dashboard.
// Imported by controllers/widgetController.js.
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import { emitToVisitor } from '../socket/index.js'
import { broadcastToAgents, serializeForVisitor, toVisitorMessage } from './conversationService.js'
import { listMessages, saveMessage } from './messageService.js'

// Inbox name for chats started from the website widget. Used in: this file (startChat).
const WEBSITE_INBOX = 'Website'

/**
 * Returns the contact with this email (bumping lastActivity) or creates a new one. An existing contact's
 * name is never changed here, because the visitor is not signed in.
 * Used in: this file (startChat).
 */
const findOrCreateContact = async ({ name, email }) => {
  const existing = await Contact.findOneAndUpdate({ email }, { lastActivity: new Date() }, { new: true })
  if (existing) return existing
  try {
    return await Contact.create({ name, email })
  } catch (err) {
    if (err.code !== 11000) throw err
    return Contact.findOne({ email })
  }
}

/**
 * Loads the visitor's conversation (contact populated) or throws 404 'widget.session_invalid'.
 * Used in: this file (getChat, sendMessage).
 */
const findVisitorConversation = async (conversationId) => {
  const conversation = await Conversation.findById(conversationId).populate('contact')
  if (!conversation) throw helper.httpError(StatusCodes.NOT_FOUND, 'widget.session_invalid')
  return conversation
}

/**
 * The visitor's latest public messages, oldest first (private notes are never loaded).
 * Used in: this file (getChat, rate).
 */
const publicMessages = async (conversationId) =>
  (await listMessages(conversationId, { limit: constant.inboxPaging.widgetHistory, publicOnly: true })).messages

/**
 * Widget service methods. Used in: controllers/widgetController.js.
 */
export const widgetService = {
  /**
   * Creates (or reuses) the contact, opens a new Website conversation with the first message, alerts agents
   * and returns { visitorToken, conversation } — the token lets this browser reopen only this conversation.
   * Used in: controllers/widgetController.js (startChat, POST /v1/widget/chat/start).
   */
  startChat: async ({ name, email, text }) => {
    const contact = await findOrCreateContact({ name, email })
    const conversation = new Conversation({ contact: contact._id, inbox: WEBSITE_INBOX, unread: 1, lastMessageAt: new Date() })
    const message = await saveMessage(conversation, { sender: constant.messageSender.contact, text })
    await conversation.populate('contact')
    await broadcastToAgents(conversation, true, conversation, message)
    return { visitorToken: helper.generateVisitorToken(conversation.id), conversation: serializeForVisitor(conversation, [message]) }
  },

  /**
   * Returns the visitor's conversation with its public messages (used to restore the chat after a refresh).
   * Used in: controllers/widgetController.js (getChat, GET /v1/widget/chat).
   */
  getChat: async (conversationId) =>
    serializeForVisitor(await findVisitorConversation(conversationId), await publicMessages(conversationId)),

  /**
   * Saves a visitor message, reopens a resolved or snoozed conversation, bumps unread, pushes it to agents (and the visitor's
   * other tabs) and returns { message, status }.
   * Used in: controllers/widgetController.js (sendMessage, POST /v1/widget/chat/messages).
   */
  sendMessage: async (conversationId, { text }) => {
    const conversation = await findVisitorConversation(conversationId)
    const { resolved, snoozed } = constant.conversationStatus
    const reopened = conversation.status === resolved
    const woken = reopened || conversation.status === snoozed
    const saved = await saveMessage(conversation, { sender: constant.messageSender.contact, text }, (created) => {
      conversation.unread += 1
      conversation.lastMessageAt = created.createdAt
      if (woken) conversation.setStatus(constant.conversationStatus.open)
    })
    await Contact.updateOne({ _id: conversation.contact._id }, { lastActivity: new Date() })

    const message = toVisitorMessage(saved)
    emitToVisitor(conversation.id, 'widget:message', message)
    if (reopened) emitToVisitor(conversation.id, 'widget:status', { status: conversation.status, canRate: false })
    await broadcastToAgents(conversation, true, conversation, saved)
    return { message, status: conversation.status }
  },

  /**
   * Saves the visitor's 1–5 rating (and optional comment) of a resolved chat, once per resolution; anything else is
   * 409 'widget.rating_closed'. The rated conversation is pushed to agents and returned as the visitor sees it.
   * Used in: controllers/widgetController.js (rate, POST /v1/widget/chat/rating).
   */
  rate: async (conversationId, { score, comment }) => {
    const conversation = await findVisitorConversation(conversationId)
    if (!conversation.canBeRated()) throw helper.httpError(StatusCodes.CONFLICT, 'widget.rating_closed')
    conversation.rating = { score, comment, ratedAt: new Date() }
    await conversation.save()
    await broadcastToAgents(conversation)
    return serializeForVisitor(conversation, await publicMessages(conversationId))
  },
}
