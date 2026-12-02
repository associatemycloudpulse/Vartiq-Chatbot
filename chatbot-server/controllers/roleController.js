// HTTP handlers for Roles & Permissions; they call services/roleService.js. Imported by routes/role/roleRouter.js.
import { StatusCodes } from 'http-status-codes'
import { roleService } from '../services/roleService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Role route handlers. Used in: routes/role/roleRouter.js.
 */
export const roleController = {
  /** Used in: routes/role/roleRouter.js (GET /v1/roles). */
  list: async (req, res) => sendResponse(res, StatusCodes.OK, await roleService.list(req.user), req.__('common.fetched')),

  /** Used in: routes/role/roleRouter.js (PUT /v1/roles). */
  update: async (req, res) => sendResponse(res, StatusCodes.OK, await roleService.update(req.user, req.body, { ip: req.ip }), req.__('roles.saved')),
}
