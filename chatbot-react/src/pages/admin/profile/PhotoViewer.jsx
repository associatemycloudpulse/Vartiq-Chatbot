// Full-screen view of the profile picture alone, at its own pixel size (never stretched, so it stays sharp). Closes with the X,
// Escape or a click anywhere outside the picture.
// Styled by ./profile.css and components/shared/Modal/modal.css (.modal-backdrop). Rendered by ./PersonalDetails.jsx.
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import '../../../components/shared/Modal/modal.css'

/**
 * Props: `src` – the picture's data URL; `alt` – its description; `onClose` – called to close the view.
 * Used in: ./PersonalDetails.jsx.
 */
export default function PhotoViewer({ src, alt, onClose }) {
  const { t } = useTranslation()
  // Escape closes the view; the listener is removed on unmount.
  useEffect(() => {
    // Keydown handler: calls `onClose` for the Escape key. Used in: this effect (document keydown listener)
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop photo-viewer" role="dialog" aria-modal="true" aria-label={alt} onMouseDown={onClose}>
      <button type="button" className="photo-viewer-close" aria-label={t('common.close')} onClick={onClose}>
        <X size={22} />
      </button>
      <img className="photo-viewer-image" src={src} alt={alt} onMouseDown={(event) => event.stopPropagation()} />
    </div>
  )
}
