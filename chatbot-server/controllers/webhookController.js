// HTTP handlers for webhooks called by Meta (Facebook Messenger, Instagram, WhatsApp); they call services/messengerService.js,
// services/instagramService.js and services/whatsappService.js.
// Replies are plain text / empty bodies as Meta expects, not the usual { success, message, data } JSON.
// Imported by routes/webhook/webhookRouter.js.
import { StatusCodes } from 'http-status-codes'
import { instagramService } from '../services/instagramService.js'
import { messengerService } from '../services/messengerService.js'
import { whatsappService } from '../services/whatsappService.js'

/**
 * Builds the pair of handlers every Meta channel has: answer the one-time URL check, and receive events.
 * Used in: this file (webhookController).
 */
const metaHandlers = (service) => ({
  /**
   * Answers Meta's webhook verification with the challenge (200) or 403 when the verify token is wrong.
   */
  verify: async (req, res) => {
    const challenge = await service.verifyWebhook(req.query)
    if (challenge === null) return res.sendStatus(StatusCodes.FORBIDDEN)
    res.status(StatusCodes.OK).type('text/plain').send(String(challenge))
  },

  /**
   * Receives events: 200 once saved, 401 when the signature or connection check fails.
   */
  receive: async (req, res) => {
    const accepted = await service.handleWebhook({
      rawBody: req.rawBody,
      signature: req.headers['x-hub-signature-256'],
      body: req.body,
    })
    res.sendStatus(accepted ? StatusCodes.OK : StatusCodes.UNAUTHORIZED)
  },
})

const messenger = metaHandlers(messengerService)
const instagram = metaHandlers(instagramService)
const whatsapp = metaHandlers(whatsappService)

/**
 * Webhook route handlers. Used in: routes/webhook/webhookRouter.js.
 */
export const webhookController = {
  // GET / POST /v1/webhooks/messenger
  verifyMessenger: messenger.verify,
  receiveMessenger: messenger.receive,
  // GET / POST /v1/webhooks/instagram
  verifyInstagram: instagram.verify,
  receiveInstagram: instagram.receive,
  // GET / POST /v1/webhooks/whatsapp
  verifyWhatsapp: whatsapp.verify,
  receiveWhatsapp: whatsapp.receive,
}
