// DeleteConfirmationModal: the confirmation dialog for deleting a record (red warning style, "Delete" button, "This cannot be undone").
// It is ConfirmationModal with the destructive defaults; see that file for every prop (recordType, recordName, impacts, consequences,
// requireText, onConfirm, successMessage, onClose).
// Used in: ./useConfirmation.jsx (confirmDelete).
import { useTranslation } from 'react-i18next'
import ConfirmationModal from './ConfirmationModal'

/**
 * Delete dialog. Takes the props of ConfirmationModal; `title` and the button texts default to the delete wording.
 */
export default function DeleteConfirmationModal({ title, confirmLabel, ...props }) {
  const { t } = useTranslation()
  return <ConfirmationModal tone="danger" title={title ?? t('confirmModal.deleteTitle')} confirmLabel={confirmLabel ?? t('common.delete')} {...props} />
}
