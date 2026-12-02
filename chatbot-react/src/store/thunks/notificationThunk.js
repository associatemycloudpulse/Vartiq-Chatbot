// Notification bell API thunks (list, unread count, mark one / all as read, open the conversation of a notification).
// Results are handled in store/slices/notificationSlice.js.
// Imported by: store/slices/notificationSlice.js, layouts/AdminLayout.jsx, components/admin/NotificationBell.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

// Notifications asked for in one page. Used in: this file (fetchNotifications).
const PAGE_SIZE = 20

/**
 * Loads one page of the user's notifications, newest first. `{ append: true }` asks for the page after the ones already loaded
 * (the `nextCursor` of the last answer), otherwise the list is read again from the start. The answer also carries the unread number.
 * API: GET notifications/list (pathObj.NOTIFICATION_LIST).
 * Used in: layouts/AdminLayout.jsx (first load, reconnect) and components/admin/NotificationBell.jsx (Load more, retry).
 */
export const fetchNotifications = createApiThunk('notification/fetch', (arg, { getState, signal }) => {
  const { nextCursor } = getState().notification
  const before = arg?.append && nextCursor ? nextCursor : undefined
  return apiGet(pathObj.NOTIFICATION_LIST, { limit: PAGE_SIZE, before }, { signal })
})

/**
 * Marks one notification as read. Resolves with { notification, unreadCount }.
 * API: POST notifications/read (pathObj.NOTIFICATION_READ).
 * Used in: components/admin/NotificationBell.jsx (the check button and opening a notification).
 */
export const markNotificationRead = createApiThunk('notification/markRead', (id) => apiPost(pathObj.NOTIFICATION_READ, { id }))

/**
 * Marks every notification as read. Resolves with { updated, unreadCount }.
 * API: POST notifications/read-all (pathObj.NOTIFICATION_READ_ALL).
 * Used in: components/admin/NotificationBell.jsx ("Mark all as read").
 */
export const markAllNotificationsRead = createApiThunk('notification/markAllRead', () => apiPost(pathObj.NOTIFICATION_READ_ALL))

/**
 * Loads the exact conversation a notification is about (404 when the user may no longer open it).
 * API: GET conversations/get (pathObj.CONVERSATION_GET).
 * Used in: components/admin/NotificationBell.jsx (opening a notification).
 */
export const fetchConversationById = createApiThunk('notification/openConversation', (conversationId, { signal }) =>
  apiGet(pathObj.CONVERSATION_GET, { conversationId }, { signal }),
)
