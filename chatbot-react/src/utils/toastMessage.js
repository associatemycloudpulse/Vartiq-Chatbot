// Toast helpers (react-toastify): one look for the whole app (green success, red error, orange warning, blue info; see
// the .Toastify rules in assets/css/style.css) and no duplicates. Toasts render in the ToastContainer in App.jsx.
// A message may be a translation key ('errors.network') or ready text (a server message, or text already built with t()):
// it is passed through i18n.t, which leaves text that is not a key unchanged.
// Every toast gets a stable id: by default its type and text, so the same message is never stacked twice while it is on
// screen; pass `{ id }` to tie a toast to one event (a later toast with that id replaces it instead of adding another).
// The one ToastContainer (App.jsx) takes its settings from `toastContainerProps` below: top-right, at most three at once, a slide-in
// and fade-out animation (assets/css/style.css, "Toasts"), closable by click or the × button.
// Imported by: auth pages, contact page, help center article page, helpers/asyncAction.js and the dashboard pages.
import { cssTransition, toast } from 'react-toastify'
import i18n from 'locales/i18n'
import { isAbortError } from 'services/errorHandler'
import { cap } from 'helpers/classNames'


// Ids of the toasts on screen or waiting their turn (the container shows three at a time), so a repeat of one that is
// still queued is not added again. Used in: this file (show, the onChange listener).
const pending = new Set()
toast.onChange(({ id, status }) => {
  if (status === 'removed') pending.delete(id)
})

// How long each kind stays on screen (ms): errors and warnings get longer, as they usually need reading.
// Used in: this file (show).
const DURATION = { success: 3000, info: 4000, warning: 5000, error: 6000 }

// Slide in from the right and fade out; the keyframes are `toast-slide-in` / `toast-fade-out` in assets/css/style.css.
// Used in: this file (toastContainerProps).
const ToastTransition = cssTransition({ enter: 'toastEnter', exit: 'toastExit', collapseDuration: 200 })

/**
 * Settings of the app's single ToastContainer: top-right corner (its offsets from the header and the screen edge are CSS variables
 * in assets/css/style.css), three toasts at most (more wait their turn), newest on top, closed by a click or the × button, paused
 * while the pointer is over them. `autoClose` is only a fallback: each kind sets its own duration in `show` below.
 * Used in: App.jsx (<ToastContainer {...toastContainerProps} />).
 */
export const toastContainerProps = {
  position: 'top-right',
  autoClose: 4000,
  limit: 3,
  newestOnTop: true,
  closeOnClick: true,
  pauseOnHover: true,
  transition: ToastTransition,
}

/**
 * The toast text in the current language. Used in: this file.
 */
const text = (message) => (typeof message === 'string' ? i18n.t(message) : message)

/**
 * Shows (or, when a toast with the same id is still on screen, replaces) a toast of `type` and returns its id.
 * Used in: this file (successToast, errorToast, warningToast, infoToast).
 */
function show(type, message, { id } = {}) {
  const content = text(message)
  const toastId = id ?? `${type}:${content}`
  const options = { type, className: `toast${cap(type)}`, autoClose: DURATION[type] }
  if (toast.isActive(toastId)) toast.update(toastId, { render: content, ...options })
  else if (!pending.has(toastId)) {
    pending.add(toastId)
    toast(content, { ...options, toastId })
  }
  return toastId
}

/**
 * Green toast for something that worked. Used in: the forms and actions of every page.
 */
export const successToast = (message, options) => show('success', message, options)

/**
 * Red toast for a failed request; returns its id (helpers/asyncAction.js dismisses it when the action is retried).
 * A request cancelled on purpose (a newer one replaced it, or its page closed) is not an error for the user: nothing is
 * shown and null is returned.
 * Used in: the forms and actions of every page, helpers/asyncAction.js.
 */
export const errorToast = (message, options) => (isAbortError(message) ? null : show('error', message, options))

/**
 * Orange toast for something the person should fix or know before going on (a missing field, an audience with nobody
 * in it). Used in: pages/admin/settings/*SetupModal.jsx, WhatsappTemplatesModal.jsx, inbox/ContactPanel.jsx,
 * helpCenterAdmin/CategoryManager.jsx, campaigns/CampaignDetail.jsx.
 */
export const warningToast = (message, options) => show('warning', message, options)

/**
 * Blue toast for neutral news (a new customer message). Used in: layouts/AdminLayout.jsx.
 */
export const infoToast = (message, options) => show('info', message, options)

/**
 * Removes one toast by id, or every toast when called without one (sign-out, expired session: what was said before no
 * longer applies). Used in: helpers/asyncAction.js, pages/logout/Logout.jsx, main.jsx.
 */
export const dismissToast = (id) => {
  if (id) return toast.dismiss(id)
  // Everything, including the toasts still waiting their turn.
  toast.clearWaitingQueue()
  pending.clear()
  toast.dismiss()
}
