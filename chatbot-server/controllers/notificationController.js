// HTTP handlers for the notification bell; they call services/notificationService.js.
// Imported by routes/notification/notificationRouter.js.
import { StatusCodes } from 'http-status-codes'
import { notificationService } from '../services/notificationService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Notification route handlers. Used in: routes/notification/notificationRouter.js.
 */
export const notificationController = {
  /**
   * One page of the signed-in user's notifications. Used in: GET /v1/notifications/list.
   */
  list: async (req, res) => {
    const page = await notificationService.list(req.user, req.query)
    sendResponse(res, StatusCodes.OK, page, req.__('common.fetched'))
  },

  /**
   * The signed-in user's unread number. Used in: GET /v1/notifications/unread-count.
   */
  unreadCount: async (req, res) => {
    const result = await notificationService.unreadCount(req.user)
    sendResponse(res, StatusCodes.OK, result, req.__('common.fetched'))
  },

  /**
   * Marks one notification read. Used in: POST /v1/notifications/read.
   */
  markRead: async (req, res) => {
    const result = await notificationService.markRead(req.user, req.body)
    sendResponse(res, StatusCodes.OK, result, req.__('notification.updated'))
  },

  /**
   * Marks every notification read. Used in: POST /v1/notifications/read-all.
   */
  markAllRead: async (req, res) => {
    const result = await notificationService.markAllRead(req.user)
    sendResponse(res, StatusCodes.OK, result, req.__('notification.updated'))
  },
}
