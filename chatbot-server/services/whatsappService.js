// WhatsApp webhook: verifies the webhook URL for Meta and turns incoming WhatsApp messages into inbox conversations
// (pushed live to agents). Agents reply manually from the dashboard; nothing is answered automatically.
// Imported by controllers/webhookController.js.
import i18n from 'i18n'
import constant from '../helpers/constant.js'
import messenger from '../helpers/messenger.js'
import { readWhatsappEvents, readWhatsappStatuses, whatsappAdReferral } from '../helpers/metaWebhook.js'
import Conversation from '../models/conversation.model.js'
import Message from '../models/message.model.js'
import { getWhatsappChannel } from './channelService.js'
import { broadcastToAgents } from './conversationService.js'
import { findOrCreateContact, receiveCustomerMessage } from './inboundService.js'

// Inbox name for WhatsApp conversations (one of constant.inbox). Used in: this file (handleWebhook).
const WHATSAPP_INBOX = 'WhatsApp'

const { delivered, read, sent, failed } = constant.messageDelivery

// For each status WhatsApp reports, the states a reply may be in for the report to apply. Ticks only move forward
// (sent -> delivered -> read), so a late or repeated delivery receipt never undoes a read one. Used in: this file (applyStatus).
const MOVES_FROM = { [delivered]: [sent], [read]: [sent, delivered], [failed]: [sent, delivered] }

/**
 * Applies one WhatsApp status report to the agent reply it is about: 'delivered' / 'read' update the ticks, 'failed' marks
 * the reply failed with WhatsApp's reason, and every open inbox gets the new state. Reports for an unknown message, one
 * that already moved past that state (webhook retries) or the 'sent' echo (the reply is saved as sent already) change nothing.
 * Used in: this file (handleWebhook).
 */
const applyStatus = async ({ mid, status, error }) => {
  const from = MOVES_FROM[status]
  if (!from) return
  const change = { delivery: status }
  if (status === failed) change.deliveryError = error?.title ? `${i18n.__('channel.whatsapp_undelivered')} (${error.title})` : i18n.__('channel.whatsapp_undelivered')
  const message = await Message.findOneAndUpdate(
    { externalId: mid, sender: constant.messageSender.agent, delivery: { $in: from } },
    { $set: change },
    { new: true },
  )
  if (!message) return
  const conversation = await Conversation.findById(message.conversation).populate('contact')
  if (conversation?.inbox === 'WhatsApp') await broadcastToAgents(conversation, false, conversation, message)
}

/**
 * WhatsApp service methods. Used in: controllers/webhookController.js.
 */
export const whatsappService = {
  /**
   * Meta's webhook check: returns `hub.challenge` when the mode is "subscribe" and the verify token matches, else null.
   * Used in: controllers/webhookController.js (verifyWhatsapp, GET /v1/webhooks/whatsapp).
   */
  verifyWebhook: async (query) => {
    const channel = await getWhatsappChannel()
    const ok = query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === channel.verifyToken
    return ok ? query['hub.challenge'] : null
  },

  /**
   * Handles a webhook delivery: rejects it (false) unless a number is connected and the signature matches the app
   * secret, then saves every incoming customer message and applies the delivered / read / failed reports about our replies.
   * Used in: controllers/webhookController.js (receiveWhatsapp, POST /v1/webhooks/whatsapp).
   */
  handleWebhook: async ({ rawBody, signature, body }) => {
    const channel = await getWhatsappChannel({ withSecrets: true })
    if (!channel.phoneNumberId || !messenger.isValidSignature(rawBody, signature, channel.appSecret)) return false
    if (body.object !== 'whatsapp_business_account') return true

    for (const event of readWhatsappEvents(body, channel.phoneNumberId)) {
      const contact = await findOrCreateContact({
        field: 'whatsappId',
        id: event.from,
        getName: () => event.name,
        fallbackName: `+${event.from}`,
        extra: { phone: `+${event.from}` },
      })
      await receiveCustomerMessage({
        inbox: WHATSAPP_INBOX,
        contact,
        mid: event.mid,
        text: event.text,
        sentAt: event.sentAt,
        adReferral: whatsappAdReferral(event.referral),
      })
    }
    for (const update of readWhatsappStatuses(body, channel.phoneNumberId)) await applyStatus(update)
    return true
  },
}
