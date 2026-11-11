// Facebook Messenger webhook: verifies the webhook URL for Meta and turns incoming Page messages into inbox
// conversations (pushed live to agents). Agents reply manually from the dashboard; nothing is answered automatically.
// Imported by controllers/webhookController.js.
import messenger from '../helpers/messenger.js'
import { messagingAdReferral, readMessagingEvents } from '../helpers/metaWebhook.js'
import { getMessengerChannel } from './channelService.js'
import { findOrCreateContact, receiveCustomerMessage } from './inboundService.js'

// Inbox name for Messenger conversations (one of constant.inbox). Used in: this file (handleWebhook).
const MESSENGER_INBOX = 'Messenger'

/**
 * Messenger service methods. Used in: controllers/webhookController.js.
 */
export const messengerService = {
  /**
   * Meta's webhook check: returns `hub.challenge` when the mode is "subscribe" and the verify token matches, else null.
   * Used in: controllers/webhookController.js (verifyMessenger, GET /v1/webhooks/messenger).
   */
  verifyWebhook: async (query) => {
    const channel = await getMessengerChannel()
    const ok = query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === channel.verifyToken
    return ok ? query['hub.challenge'] : null
  },

  /**
   * Handles a webhook delivery: rejects it (false) unless a Page is connected and the signature matches the app
   * secret, then saves every incoming customer message. Echoes of the Page's own messages are ignored.
   * Used in: controllers/webhookController.js (receiveMessenger, POST /v1/webhooks/messenger).
   */
  handleWebhook: async ({ rawBody, signature, body }) => {
    const channel = await getMessengerChannel({ withSecrets: true })
    if (!channel.pageId || !messenger.isValidSignature(rawBody, signature, channel.appSecret)) return false
    if (body.object !== 'page') return true

    for (const event of readMessagingEvents(body, channel.pageId)) {
      const contact = await findOrCreateContact({
        field: 'messengerId',
        id: event.senderId,
        getName: () => messenger.getProfileName(event.senderId, channel.pageAccessToken),
        fallbackName: `Messenger user ${event.senderId.slice(-4)}`,
      })
      await receiveCustomerMessage({
        inbox: MESSENGER_INBOX,
        contact,
        mid: event.mid,
        text: event.text,
        sentAt: event.sentAt,
        adReferral: messagingAdReferral(event.referral),
      })
    }
    return true
  },
}
