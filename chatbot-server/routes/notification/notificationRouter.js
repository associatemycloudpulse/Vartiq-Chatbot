// Notification bell endpoints (list, unread count, mark one / all as read), mounted under /v1.
// Every endpoint needs a signed-in inbox user (`conversation:view`); each user only ever reads and changes their OWN notifications
// (the service filters by the signed-in user's id, so another user's id is a 404, never a leak).
// Imported by routes/index.js.
import express from 'express'
import { notificationController } from '../../controllers/notificationController.js'
import constant from '../../helpers/constant.js'
import { authorize } from '../../middleware/requireRole.js'
import validation from '../../validations/schemas.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const notificationRouter = express.Router()

notificationRouter
  .get('/notifications/list', authorize(permission.conversationView), yupValidator(validation.notificationList, 'query'), notificationController.list)
  .get('/notifications/unread-count', authorize(permission.conversationView), notificationController.unreadCount)
  .post('/notifications/read', authorize(permission.conversationView), yupValidator(validation.notificationId), notificationController.markRead)
  .post('/notifications/read-all', authorize(permission.conversationView), notificationController.markAllRead)

export default notificationRouter
