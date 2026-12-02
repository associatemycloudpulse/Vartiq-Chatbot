// Browser (desktop) notifications for new customer messages, so an agent who is in another tab or window notices them.
// The browser asks the agent for permission once; without it nothing is shown and the in-page toast still works.
// Imported by: layouts/AdminLayout.jsx (shows them) and components/admin/AdminHeader.jsx (asks for permission).

/**
 * True when this browser can show notifications at all.
 * Used in: this file, components/admin/AdminHeader.jsx.
 */
export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window

/**
 * Current permission: 'granted', 'denied' or 'default' (not asked yet); 'unsupported' when the browser has none.
 * Used in: components/admin/AdminHeader.jsx (shows the "Enable notifications" button while 'default').
 */
export const notificationPermission = () => (notificationsSupported() ? Notification.permission : 'unsupported')

/**
 * Asks the agent to allow notifications (must run from a click). Resolves with the new permission.
 * Used in: components/admin/AdminHeader.jsx (bell button).
 */
export const requestNotificationPermission = async () => {
  if (!notificationsSupported()) return 'unsupported'
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

/**
 * Shows a notification when permission was given. `tag` (the conversation id) makes a newer message of the same
 * conversation replace the older notification instead of piling up; clicking it brings this tab to the front and calls
 * `onClick`. Never throws.
 * Used in: layouts/AdminLayout.jsx (a customer message arrives while the agent is not looking at that conversation).
 */
export const showDesktopNotification = (title, body, { tag, onClick } = {}) => {
  if (notificationPermission() !== 'granted') return
  try {
    const notification = new Notification(title, { body, tag })
    notification.onclick = () => {
      window.focus()
      notification.close()
      onClick?.()
    }
  } catch {
    // Some browsers only allow notifications from a service worker; the in-page toast is the fallback.
  }
}
