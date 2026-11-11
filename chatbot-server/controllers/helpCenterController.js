// HTTP handlers for help-center articles; they call services/helpCenterService.js.
// Imported by routes/helpCenter/helpCenterRouter.js.
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import { hasPermission } from '../middleware/requireRole.js'
import { helpCenterService } from '../services/helpCenterService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Help-center route handlers. Used in: routes/helpCenter/helpCenterRouter.js.
 */
export const helpCenterController = {
  /**
   * Returns categories and articles; drafts only for signed-in users who can manage the help center (admin).
   * Used in: routes/helpCenter/helpCenterRouter.js (GET /v1/help-center/articles).
   */
  list: async (req, res) => {
    const includeDrafts = hasPermission(req.user, constant.permission.helpCenterManage)
    const data = await helpCenterService.list({ includeDrafts })
    sendResponse(res, StatusCodes.OK, data, req.__('common.fetched'))
  },

  /**
   * Creates an article (201) or updates it when `id` is in the body (200).
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/save).
   */
  save: async (req, res) => {
    const article = await helpCenterService.save(req.user, req.body)
    sendResponse(res, req.body.id ? StatusCodes.OK : StatusCodes.CREATED, article, req.__('helpCenter.article_saved'))
  },

  /**
   * Deletes an article.
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/delete).
   */
  removeArticle: async (req, res) => {
    const result = await helpCenterService.removeArticle(req.body)
    sendResponse(res, StatusCodes.OK, result, req.__('helpCenter.article_deleted'))
  },

  /**
   * Creates or renames a category.
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/categories/save).
   */
  saveCategory: async (req, res) => {
    const category = await helpCenterService.saveCategory(req.body)
    sendResponse(res, req.body.id ? StatusCodes.OK : StatusCodes.CREATED, category, req.__('helpCenter.category_saved'))
  },

  /**
   * Deletes an empty category.
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/categories/delete).
   */
  removeCategory: async (req, res) => {
    const result = await helpCenterService.removeCategory(req.body)
    sendResponse(res, StatusCodes.OK, result, req.__('helpCenter.category_deleted'))
  },

  /**
   * Counts a view of a published article (public; once per visitor and article per hour).
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/view).
   */
  recordView: async (req, res) => {
    const result = await helpCenterService.recordView(req.body, req.ip)
    sendResponse(res, StatusCodes.OK, result, req.__('helpCenter.view_recorded'))
  },

  /**
   * Counts a visitor's "Was this article helpful?" answer (public; once per visitor and article per hour).
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/feedback).
   */
  recordFeedback: async (req, res) => {
    const result = await helpCenterService.recordFeedback(req.body, req.ip)
    sendResponse(res, StatusCodes.OK, result, req.__('helpCenter.feedback_recorded'))
  },

  /**
   * Publishes, unpublishes (draft) or archives an article.
   * Used in: routes/helpCenter/helpCenterRouter.js (POST /v1/help-center/articles/status).
   */
  updateStatus: async (req, res) => {
    const article = await helpCenterService.updateStatus(req.body)
    sendResponse(res, StatusCodes.OK, article, req.__('helpCenter.status_updated'))
  },
}
