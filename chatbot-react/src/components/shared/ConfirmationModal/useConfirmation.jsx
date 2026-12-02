// useConfirmation: opens the app's confirmation dialogs from a page. `confirmDelete(options)` opens the red delete dialog,
// `confirmAction(options)` one for an action that is not destructive (approve, launch); `options` are the props of ConfirmationModal
// (recordName, impacts, consequences, requireText, onConfirm, successMessage ...). Render `dialog` once in the page's JSX.
// The dialog runs `onConfirm` itself and closes when it worked, so the page only passes the API call.
// Used in: the Campaigns, Ad sets, Contacts, Help center, Demo requests and Settings pages.
import { useCallback, useState } from 'react'
import ConfirmationModal from './ConfirmationModal'
import DeleteConfirmationModal from './DeleteConfirmationModal'

/**
 * Returns { confirmDelete, confirmAction, dialog }.
 */
export function useConfirmation() {
  // { destructive, options, id } of the open dialog, or null. `id` makes a new request start a fresh dialog.
  const [request, setRequest] = useState(null)
  const close = useCallback(() => setRequest(null), [])
  const confirmDelete = useCallback((options) => setRequest({ destructive: true, options, id: Date.now() }), [])
  const confirmAction = useCallback((options) => setRequest({ destructive: false, options, id: Date.now() }), [])

  let dialog = null
  if (request) {
    const Dialog = request.destructive ? DeleteConfirmationModal : ConfirmationModal
    dialog = <Dialog key={request.id} {...request.options} onClose={close} />
  }
  return { confirmDelete, confirmAction, dialog }
}
