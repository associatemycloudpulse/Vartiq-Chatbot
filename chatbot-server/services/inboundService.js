// Shared by every external channel (Messenger, Instagram, WhatsApp): finds or creates the customer's contact and saves
// their message on their latest conversation of that inbox, then pushes it live to the agents. Agents reply manually
// from the dashboard; nothing is answered automatically.
// Imported by services/messengerService.js, services/instagramService.js and services/whatsappService.js.
import constant from '../helpers/constant.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import Message from '../models/message.model.js'
import { autoAssign } from './assignmentService.js'
import { broadcastToAgents } from './conversationService.js'
import { saveMessage } from './messageService.js'

/**
 * Returns the contact whose `field` (messengerId / instagramId / whatsappId) is `id`, creating it when the customer is new.
 * `getName()` asks the channel for the customer's name (null when it is not shared); `fallbackName` is used then.
 * `extra` holds more fields for a NEW contact (a WhatsApp phone number). A race with a parallel webhook is handled.
 * Used in: services/messengerService.js, services/instagramService.js, services/whatsappService.js.
 */
export const findOrCreateContact = async ({ field, id, getName, fallbackName, extra = {} }) => {
  const existing = await Contact.findOneAndUpdate({ [field]: id }, { lastActivity: new Date() }, { new: true })
  if (existing) return existing
  const name = (await getName?.()) || fallbackName
  try {
    return await Contact.create({ name, [field]: id, ...extra })
  } catch (err) {
    if (err.code !== 11000) throw err
    return Contact.findOne({ [field]: id })
  }
}

/**
 * Saves one customer message on their latest conversation of `inbox` (a new one if none, reopening a resolved or snoozed
 * one), skipping webhook retries of the same message id, then alerts agents live.
 * A new conversation is assigned to the agent who should have it (services/assignmentService.js autoAssign: connected, online,
 * below their limit, lightest load, taking turns); when nobody qualifies it waits unassigned until the timer hands it over. The first ad referral ({ adId, adTitle, source, ref }) is stored once.
 * Used in: services/messengerService.js, services/instagramService.js, services/whatsappService.js.
 */
export const receiveCustomerMessage = async ({ inbox, contact, mid, text, sentAt, adReferral }) => {
  let conversation = await Conversation.findOne({ contact: contact._id, inbox }).sort({ lastMessageAt: -1 })
  if (conversation && (await Message.exists({ conversation: conversation._id, externalId: mid }))) return

  const isNew = !conversation
  if (isNew) conversation = new Conversation({ contact: contact._id, inbox })
  let message
  try {
    message = await saveMessage(conversation, { sender: constant.messageSender.contact, text, externalId: mid, createdAt: sentAt }, () => {
      // A new message ends a snooze (and reopens a resolved chat).
      if ([constant.conversationStatus.resolved, constant.conversationStatus.snoozed].includes(conversation.status)) {
        conversation.setStatus(constant.conversationStatus.open)
      }
      if (adReferral && !conversation.adReferral?.adId) conversation.adReferral = adReferral
      conversation.unread += 1
      conversation.lastMessageAt = new Date()
    })
  } catch (err) {
    // A webhook retry that raced this one already saved the same message id (the transaction saved nothing).
    if (err.code === 11000) return
    throw err
  }
  // A new conversation is given to the agent who should have it. A failure here must not lose the customer's message: the
  // conversation is saved and simply waits in the unassigned queue.
  if (isNew) await autoAssign(conversation).catch((err) => console.error(`[assign] ${err.message}`))
  await conversation.populate('contact')
  await broadcastToAgents(conversation, true, conversation, message)
}
