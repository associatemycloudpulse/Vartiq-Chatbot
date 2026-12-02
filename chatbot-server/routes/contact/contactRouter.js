// Customer contact endpoints (list, create/update, delete, history), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { contactController } from '../../controllers/contactController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const contactRouter = express.Router()

contactRouter
  // Public: the unsubscribe link of a campaign email (a page with a confirm button) and the button / one-click POST.
  .get('/contacts/unsubscribe', contactController.unsubscribePage)
  .post('/contacts/unsubscribe', contactController.unsubscribe)
  .get('/contacts/list', authorize(permission.contactManage), yupValidator(validation.contactList, 'query'), contactController.list)
  .post('/contacts/save', authorize(permission.contactManage), yupValidator(validation.saveContact), idempotent('contact-save'), preventDuplicateSubmit, contactController.save)
  // Bulk upload: one chunk of rows read from an Excel / CSV file (the React app sends big files chunk by chunk).
  // Import preview: the same rows, checked but not saved (same chunk shape as the import).
  .post('/contacts/import/check', authorize(permission.contactManage), yupValidator(validation.importContacts), contactController.checkMany)
  .post('/contacts/import', authorize(permission.contactManage), yupValidator(validation.importContacts), contactController.importMany)
  .post('/contacts/delete', authorize(permission.contactManage), yupValidator(validation.deleteContact), preventDuplicateSubmit, contactController.remove)
  .post('/contacts/history', authorize(permission.contactManage), yupValidator(validation.contactHistory), contactController.history)

export default contactRouter
