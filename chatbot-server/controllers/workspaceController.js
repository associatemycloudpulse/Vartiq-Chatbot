// HTTP handlers for workspace settings (Settings → General); business logic lives in services/workspaceService.js.
// Imported by routes/workspace/workspaceRouter.js.
import { StatusCodes } from 'http-status-codes'
import { workspaceService } from '../services/workspaceService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Workspace controller methods. Used in: routes/workspace/workspaceRouter.js.
 */
export const workspaceController = {
  // GET /v1/workspace
  get: async (req, res) => {
    const data = await workspaceService.get()
    sendResponse(res, StatusCodes.OK, data, req.__('common.fetched'))
  },

  // PUT /v1/workspace/update
  update: async (req, res) => {
    const data = await workspaceService.update(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, data, req.__('workspace.saved'))
  },

  // POST /v1/workspace/delete
  remove: async (req, res) => {
    const data = await workspaceService.remove(req.user, req.body, { ip: req.ip })
    sendResponse(res, StatusCodes.OK, data, req.__('workspace.deleted'))
  },
}
