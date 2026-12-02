// Instagram webhook: verifies the webhook URL for Meta and turns incoming Instagram direct messages into inbox
// conversations (pushed live to agents). Agents reply manually from the dashboard; nothing is answered automatically.
// Imported by controllers/webhookController.js.
import instagram from '../helpers/instagram.js'
import messenger from '../helpers/messenger.js'
import { messagingAdReferral, readMessagingEvents } from '../helpers/metaWebhook.js'
import { getInstagramChannel } from './channelService.js'
import { findOrCreateContact, receiveCustomerMessage } from './inboundService.js'

// Inbox name for Instagram conversations (one of constant.inbox). Used in: this file (handleWebhook).
const INSTAGRAM_INBOX = 'Instagram'

/**
 * Instagram service methods. Used in: controllers/webhookController.js.
 */
export const instagramService = {
  /**
   * Meta's webhook check: returns `hub.challenge` when the mode is "subscribe" and the verify token matches, else null.
   * Used in: controllers/webhookController.js (verifyInstagram, GET /v1/webhooks/instagram).
   */
  verifyWebhook: async (query) => {
    const channel = await getInstagramChannel()
    const ok = query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === channel.verifyToken
    return ok ? query['hub.challenge'] : null
  },

  /**
   * Handles a webhook delivery: rejects it (false) unless an account is connected and the signature matches the app
   * secret, then saves every incoming customer message. Echoes of the account's own messages are ignored.
   * Used in: controllers/webhookController.js (receiveInstagram, POST /v1/webhooks/instagram).
   */
  handleWebhook: async ({ rawBody, signature, body }) => {
    const channel = await getInstagramChannel({ withSecrets: true })
    if (!channel.instagramId || !messenger.isValidSignature(rawBody, signature, channel.appSecret)) return false
    if (body.object !== 'instagram') return true

    for (const event of readMessagingEvents(body, channel.instagramId)) {
      const contact = await findOrCreateContact({
        field: 'instagramId',
        id: event.senderId,
        getName: () => instagram.getProfileName(event.senderId, channel.pageAccessToken),
        fallbackName: `Instagram user ${event.senderId.slice(-4)}`,
      })
      await receiveCustomerMessage({
        inbox: INSTAGRAM_INBOX,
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
