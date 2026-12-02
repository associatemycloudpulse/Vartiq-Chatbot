// Quick reply endpoints (list for the inbox composer; create / update / delete for admins), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { quickReplyController } from '../../controllers/quickReplyController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const quickReplyRouter = express.Router()

quickReplyRouter
  .get('/quick-replies', authorize(permission.quickReplyView), quickReplyController.list)
  .post('/quick-replies/save', authorize(permission.quickReplyManage), yupValidator(validation.saveQuickReply), idempotent('quick-reply-save'), preventDuplicateSubmit, quickReplyController.save)
  .post('/quick-replies/delete', authorize(permission.quickReplyManage), yupValidator(validation.quickReplyId), preventDuplicateSubmit, quickReplyController.remove)

export default quickReplyRouter
