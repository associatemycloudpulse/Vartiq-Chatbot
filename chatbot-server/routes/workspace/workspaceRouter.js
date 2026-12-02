// Workspace settings endpoints (Settings → General; admin only), mounted under /v1.
// Imported by routes/index.js (mounted under /v1 by app.js).
import express from 'express'
import { workspaceController } from '../../controllers/workspaceController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { authLimiter } from '../../middleware/rateLimiter.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const workspaceRouter = express.Router()

workspaceRouter
  .get('/workspace', authorize(permission.workspaceManage), workspaceController.get)
  .put('/workspace/update', authorize(permission.workspaceManage), yupValidator(validation.updateWorkspace), workspaceController.update)
  // Rate-limited like sign-in, because it checks the admin's password.
  .post(
    '/workspace/delete',
    authLimiter,
    authorize(permission.workspaceManage),
    yupValidator(validation.deleteWorkspace),
    preventDuplicateSubmit,
    workspaceController.remove,
  )

export default workspaceRouter
