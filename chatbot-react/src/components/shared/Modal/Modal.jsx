// Modal: reusable dialog box with a dark backdrop, title bar and close button.
// Styled by `components/shared/Modal/modal.css`. Rendered by `pages/admin/contacts/ContactFormModal.jsx`
// `pages/admin/helpCenterAdmin/ArticleEditor.jsx` and the `pages/admin/team/*` dialogs.
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import './modal.css'

/**
 * Dialog wrapper. Props: `title` – heading text; `onClose` – called on Escape, backdrop click or X button;
 * `children` – the modal body content; `wide` – a roomier box (up to 940px) for dialogs that lay their content out in columns.
 * Used in: `pages/admin/contacts/ContactFormModal.jsx`, `pages/admin/helpCenterAdmin/ArticleEditor.jsx`
 */
export default function Modal({ title, onClose, children, wide = false }) {
  const { t } = useTranslation()
  // Close the modal when Escape is pressed; removes the key listener on unmount.
  useEffect(() => {
    // Keydown handler: calls `onClose` for the Escape key. Used in: this effect (document keydown listener)
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // Clicking the backdrop closes the modal; clicks inside the box are stopped so they don't reach the backdrop.
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className={wide ? 'modal modal-wide' : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label={t('common.close')} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}
