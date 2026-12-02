// Roles & Permissions endpoints, mounted under /v1. Superadmin and admin only (permission roles:manage).
// Imported by routes/index.js.
import express from 'express'
import { roleController } from '../../controllers/roleController.js'
import constant from '../../helpers/constant.js'
import validation from '../../validations/schemas.js'
import { preventDuplicateSubmit } from '../../middleware/duplicateGuard.js'
import { authorize } from '../../middleware/requireRole.js'
import yupValidator from '../../validations/yupValidator.js'

const { permission } = constant

const roleRouter = express.Router()

roleRouter
  // GET /v1/roles: the roles the signed-in user may restrict, with each permission's state.
  .get('/roles', authorize(permission.rolesManage), roleController.list)
  // PUT /v1/roles { role, permissions: [allowed permission names] }: restrict a role.
  .put('/roles', authorize(permission.rolesManage), yupValidator(validation.updateRole), preventDuplicateSubmit, roleController.update)

export default roleRouter
