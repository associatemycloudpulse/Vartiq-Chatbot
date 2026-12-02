// Help-center endpoints (public list and view count; admin create/update/delete articles, status, categories), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { helpCenterController } from '../../controllers/helpCenterController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { idempotent } from '../../middleware/idempotency.js'
import { authorize } from '../../middleware/requireRole.js'
import { optionalToken } from '../../middleware/verifyToken.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const helpCenterRouter = express.Router()

helpCenterRouter
  // Public list; drafts only if optionalToken resolves to a user with the helpCenterManage permission (admin).
  .get('/help-center/articles', optionalToken, helpCenterController.list)
  .post('/help-center/articles/save', authorize(permission.helpCenterManage), yupValidator(validation.saveArticle), idempotent('article-save'), preventDuplicateSubmit, helpCenterController.save)
  // Public: a visitor opened a published article (counted once per visitor and article per hour).
  .post('/help-center/articles/view', yupValidator(validation.viewArticle), helpCenterController.recordView)
  // Public: a visitor answered "Was this article helpful?" (counted once per visitor and article per hour).
  .post('/help-center/articles/feedback', yupValidator(validation.articleFeedback), helpCenterController.recordFeedback)
  .post('/help-center/articles/delete', authorize(permission.helpCenterManage), yupValidator(validation.deleteArticle), helpCenterController.removeArticle)
  .post('/help-center/categories/save', authorize(permission.helpCenterManage), yupValidator(validation.saveCategory), idempotent('category-save'), preventDuplicateSubmit, helpCenterController.saveCategory)
  .post('/help-center/categories/delete', authorize(permission.helpCenterManage), yupValidator(validation.deleteCategory), helpCenterController.removeCategory)
  .post('/help-center/articles/status', authorize(permission.helpCenterManage), yupValidator(validation.articleStatus), helpCenterController.updateStatus)

export default helpCenterRouter
