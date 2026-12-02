// Webhooks called by Meta (public; POST requests are authenticated by their X-Hub-Signature-256), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { webhookController } from '../../controllers/webhookController.js'

const webhookRouter = express.Router()

webhookRouter
  // GET /v1/webhooks/messenger: Meta's one-time check of the callback URL and verify token.
  .get('/webhooks/messenger', webhookController.verifyMessenger)
  // POST /v1/webhooks/messenger: new messages sent to the connected Facebook Page.
  .post('/webhooks/messenger', webhookController.receiveMessenger)
  // Same two calls for the connected Instagram account.
  .get('/webhooks/instagram', webhookController.verifyInstagram)
  .post('/webhooks/instagram', webhookController.receiveInstagram)
  // Same two calls for the connected WhatsApp number.
  .get('/webhooks/whatsapp', webhookController.verifyWhatsapp)
  .post('/webhooks/whatsapp', webhookController.receiveWhatsapp)

export default webhookRouter
