// Settings → Inboxes endpoints (admin auth required), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { channelController } from '../../controllers/channelController.js'
import { whatsappTemplateController } from '../../controllers/whatsappTemplateController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { heavyLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const channelRouter = express.Router()

// Connecting a channel and creating / syncing WhatsApp templates call Meta or a mail server, so they also count toward
// heavyLimiter (middleware/rateLimiter.js).
channelRouter
  .get('/channels', authorize(permission.channelManage), channelController.status)
  .post('/channels/messenger/connect', authorize(permission.channelManage), heavyLimiter, yupValidator(validation.connectMessenger), preventDuplicateSubmit, channelController.connectMessenger)
  .post('/channels/messenger/disconnect', authorize(permission.channelManage), channelController.disconnectMessenger)
  .post('/channels/instagram/connect', authorize(permission.channelManage), heavyLimiter, yupValidator(validation.connectInstagram), preventDuplicateSubmit, channelController.connectInstagram)
  .post('/channels/instagram/disconnect', authorize(permission.channelManage), channelController.disconnectInstagram)
  .post('/channels/whatsapp/connect', authorize(permission.channelManage), heavyLimiter, yupValidator(validation.connectWhatsapp), preventDuplicateSubmit, channelController.connectWhatsapp)
  .post('/channels/whatsapp/disconnect', authorize(permission.channelManage), channelController.disconnectWhatsapp)
  // WhatsApp message templates (Meta approves them): list, create, refresh from Meta, delete.
  .get('/channels/whatsapp/templates', authorize(permission.channelManage), whatsappTemplateController.list)
  .post('/channels/whatsapp/templates', authorize(permission.channelManage), heavyLimiter, yupValidator(validation.createWhatsappTemplate), idempotent('whatsapp-template-create'), preventDuplicateSubmit, whatsappTemplateController.create)
  .post('/channels/whatsapp/templates/sync', authorize(permission.channelManage), heavyLimiter, whatsappTemplateController.sync)
  .post('/channels/whatsapp/templates/:id/delete', authorize(permission.channelManage), yupValidator(validation.templateId, 'params'), preventDuplicateSubmit, whatsappTemplateController.remove)
  .post('/channels/email/connect', authorize(permission.channelManage), heavyLimiter, yupValidator(validation.connectEmail), preventDuplicateSubmit, channelController.connectEmail)
  .post('/channels/email/disconnect', authorize(permission.channelManage), channelController.disconnectEmail)

export default channelRouter
