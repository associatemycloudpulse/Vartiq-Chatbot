// Support-inbox conversation endpoints (list, thread, overview, reply, status, snooze, tags, urgency, assign, read), mounted under /v1.
// Two checks on every endpoint: `authorize` (valid JWT for an active user whose role has the permission, else 401/403),
// then services/conversationService.js limits each query to the conversations that user may access
// (helpers/conversationAccess.js; anything else is 404).
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { conversationController } from '../../controllers/conversationController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const conversationRouter = express.Router()

conversationRouter
  .get('/conversations/list', authorize(permission.conversationView), yupValidator(validation.conversationList, 'query'), conversationController.list)
  .get('/conversations/get', authorize(permission.conversationView), yupValidator(validation.conversationGet, 'query'), conversationController.get)
  .get('/conversations/messages', authorize(permission.conversationView), yupValidator(validation.conversationMessages, 'query'), conversationController.messages)
  .get('/conversations/attachment', authorize(permission.conversationView), yupValidator(validation.conversationAttachment, 'query'), conversationController.attachment)
  .get('/conversations/overview', authorize(permission.conversationView), conversationController.overview)
  .post('/conversations/send-message', authorize(permission.conversationReply), yupValidator(validation.sendMessage), idempotent('message-send'), preventDuplicateSubmit, conversationController.sendMessage)
  .post('/conversations/retry-message', authorize(permission.conversationPublicReply), yupValidator(validation.retryMessage), conversationController.retryMessage)
  .post('/conversations/status', authorize(permission.conversationStatus), yupValidator(validation.conversationStatus), conversationController.updateStatus)
  .post('/conversations/snooze', authorize(permission.conversationStatus), yupValidator(validation.conversationSnooze), conversationController.snooze)
  .post('/conversations/labels', authorize(permission.conversationTriage), yupValidator(validation.conversationLabels), conversationController.setLabels)
  .post('/conversations/priority', authorize(permission.conversationTriage), yupValidator(validation.conversationPriority), conversationController.setPriority)
  .post('/conversations/assign', authorize(permission.conversationAssign), yupValidator(validation.assignConversation), conversationController.assign)
  .post('/conversations/read', authorize(permission.conversationView), yupValidator(validation.conversationId), conversationController.markRead)

export default conversationRouter
