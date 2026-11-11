// Website live chat endpoints for visitors (public, rate-limited), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { widgetController } from '../../controllers/widgetController.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { publicFormLimiter, widgetChatLimiter } from '../../middleware/rateLimiter.js'
import verifyVisitor from '../../middleware/verifyVisitor.js'
import yupValidator from '../../validations/yupValidator.js'

const widgetRouter = express.Router()

widgetRouter
  // POST /v1/widget/chat/start (public): create a conversation with the visitor's name, email and first message.
  .post('/widget/chat/start', publicFormLimiter, yupValidator(validation.widgetStart), idempotent('widget-chat-start'), preventDuplicateSubmit, widgetController.startChat)
  // GET /v1/widget/chat (visitor token): the visitor's conversation, to restore the chat after a refresh.
  .get('/widget/chat', widgetChatLimiter, verifyVisitor, widgetController.getChat)
  // POST /v1/widget/chat/messages (visitor token): send another message to the support team.
  .post('/widget/chat/messages', widgetChatLimiter, verifyVisitor, yupValidator(validation.widgetMessage), idempotent('widget-message-send'), preventDuplicateSubmit, widgetController.sendMessage)
  // POST /v1/widget/chat/rating (visitor token): rate a resolved chat 1–5 with an optional comment, once per resolution.
  .post('/widget/chat/rating', widgetChatLimiter, verifyVisitor, yupValidator(validation.widgetRating), preventDuplicateSubmit, widgetController.rate)

export default widgetRouter
