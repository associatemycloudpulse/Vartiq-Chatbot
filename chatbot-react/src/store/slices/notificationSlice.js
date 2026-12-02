// Notification bell state: the loaded notifications (newest first), the unread number the server counted, and the load status.
// Live pushes ('notification:new' / 'notification:count', see layouts/AdminLayout.jsx) update it without a refresh; the list comes
// from the server on sign-in, so nothing is lost on a reload. Nothing here is saved in the browser.
// Imported by: store/rootReducer.js, components/admin/NotificationBell.jsx, layouts/AdminLayout.jsx.
import { createSlice } from '@reduxjs/toolkit'
import { fetchNotifications, markAllNotificationsRead, markNotificationRead } from 'store/thunks/notificationThunk'

export const notificationInitialState = {
  items: [],
  unreadCount: 0,
  hasMore: false,
  nextCursor: null,
  // 'idle' | 'loading' | 'ready' | 'failed'; `loadingMore` is true while the next page is on its way.
  status: 'idle',
  loadingMore: false,
  error: '',
}

/** Puts a notification at the top (replacing the one with the same id: a repeat updates it, it is not listed twice). */
const putFirst = (state, notification) => {
  state.items = [notification, ...state.items.filter((item) => item.id !== notification.id)]
}

const notificationSlice = createSlice({
  name: 'notification',
  initialState: notificationInitialState,
  reducers: {
    // A live push: the saved notification and the unread number the server counted after saving it.
    receiveNotification: (state, { payload }) => {
      putFirst(state, payload.notification)
      state.unreadCount = payload.unreadCount
    },
    // The unread number alone (after reading in another tab).
    setUnreadCount: (state, { payload }) => {
      state.unreadCount = payload
    },
    // Reads a notification in the list at once, before the server answers (the answer sets the exact number).
    markReadLocal: (state, { payload }) => {
      const item = state.items.find((entry) => entry.id === payload)
      if (item && !item.isRead) {
        item.isRead = true
        item.readAt = Date.now()
        state.unreadCount = Math.max(0, state.unreadCount - 1)
      }
    },
    // Back to nothing (sign-out resets the whole store through store/rootReducer.js; this is for tests and explicit resets).
    resetNotifications: () => notificationInitialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state, action) => {
        if (action.meta.arg?.append) state.loadingMore = true
        else if (state.status !== 'ready') state.status = 'loading'
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        const { items, hasMore, nextCursor, unreadCount } = action.payload
        state.items = action.meta.arg?.append ? [...state.items, ...items.filter((item) => !state.items.some((known) => known.id === item.id))] : items
        state.hasMore = hasMore
        state.nextCursor = nextCursor
        state.unreadCount = unreadCount
        state.status = 'ready'
        state.loadingMore = false
        state.error = ''
      })
      .addCase(fetchNotifications.rejected, (state, action) => {
        state.loadingMore = false
        if (action.meta.aborted) return
        // A failed background re-read keeps what is already shown; only a first load shows the error state.
        if (state.status !== 'ready') {
          state.status = 'failed'
          state.error = action.payload ?? ''
        }
      })
      .addCase(markNotificationRead.fulfilled, (state, { payload }) => {
        const item = state.items.find((entry) => entry.id === payload.notification.id)
        if (item) Object.assign(item, payload.notification)
        state.unreadCount = payload.unreadCount
      })
      .addCase(markAllNotificationsRead.fulfilled, (state) => {
        state.items.forEach((item) => {
          item.isRead = true
          item.readAt ??= Date.now()
        })
        state.unreadCount = 0
      })
  },
})

export const { receiveNotification, setUnreadCount, markReadLocal, resetNotifications } = notificationSlice.actions
export default notificationSlice.reducer
