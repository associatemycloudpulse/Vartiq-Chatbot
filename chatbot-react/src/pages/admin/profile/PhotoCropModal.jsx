// Dialog to frame a chosen profile picture: drag to move it, slider to zoom, round preview of what will be saved.
// Styled by ./profile.css. Rendered by ./PersonalDetails.jsx.
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Modal from 'components/shared/Modal/Modal'
import { CROP_VIEW, MAX_ZOOM, clampView, drawCrop } from 'helpers/avatarImage'

/**
 * Props: `bitmap` – the decoded picture; `onSave(view)` – called with the chosen framing; `onClose` – cancel.
 * Used in: ./PersonalDetails.jsx.
 */
export default function PhotoCropModal({ bitmap, onSave, onClose }) {
  const { t } = useTranslation()
  const canvas = useRef(null)
  const drag = useRef(null)
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })

  // Repaints the frame whenever the framing changes.
  useEffect(() => {
    drawCrop(canvas.current.getContext('2d'), bitmap, view, CROP_VIEW)
  }, [bitmap, view])

  // Drag handlers: remember where the drag began, then move the picture with the pointer (kept inside the frame).
  const onPointerDown = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, startY: event.clientY, x: view.x, y: view.y }
  }
  const onPointerMove = (event) => {
    if (!drag.current) return
    const { startX, startY, x, y } = drag.current
    setView((current) => clampView(bitmap, { zoom: current.zoom, x: x + event.clientX - startX, y: y + event.clientY - startY }))
  }
  const onPointerUp = () => {
    drag.current = null
  }

  return (
    <Modal title={t('profile.photo.cropTitle')} onClose={onClose}>
      <div className="photo-crop">
        <div
          className="photo-crop-frame"
          style={{ width: CROP_VIEW, height: CROP_VIEW }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <canvas ref={canvas} width={CROP_VIEW} height={CROP_VIEW} />
          <span className="photo-crop-mask" />
        </div>
        <p className="muted text-sm">{t('profile.photo.cropHint')}</p>
        <label className="photo-crop-zoom">
          <span className="form-label">{t('profile.photo.zoom')}</span>
          <input
            type="range"
            min="1"
            max={MAX_ZOOM}
            step="0.01"
            value={view.zoom}
            onChange={(event) => setView((current) => clampView(bitmap, { ...current, zoom: Number(event.target.value) }))}
          />
        </label>
        <div className="profile-buttons">
          <button type="button" className="btn btn-primary" onClick={() => onSave(view)}>
            {t('profile.photo.savePicture')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setView({ zoom: 1, x: 0, y: 0 })}>
            {t('profile.photo.reset')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
