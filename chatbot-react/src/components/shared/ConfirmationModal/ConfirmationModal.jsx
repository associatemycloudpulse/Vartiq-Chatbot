// ConfirmationModal: the app's own confirmation dialog, used instead of the browser's window.confirm(). It names the record, lists
// the records that go with it, explains the consequences and runs the action itself: the confirm button shows a spinner and
// ignores repeated clicks while the request runs, the dialog closes only after it worked (a success toast), and a failure
// stays in the dialog as an error message so the person can try again or cancel.
// Keyboard: Escape cancels (not while the request runs), Tab stays inside the dialog, the safe button (or the confirm-text field)
// has the focus when it opens and the element that had the focus gets it back when it closes. For a high-impact deletion
// `requireText` makes the person type the record name before the button works.
// Styled by ./confirmationModal.css. Wrapped by ./DeleteConfirmationModal.jsx; opened through ./useConfirmation.jsx.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CircleHelp, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { getErrorMessage, isAbortError } from 'services/errorHandler'
import { successToast } from 'utils/toastMessage'
import './confirmationModal.css'

// What can take the focus inside the dialog (for the Tab trap). Used in: this file (keyboard handler).
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

/**
 * Props:
 *  - `tone`: 'danger' (red, a warning icon: destructive actions) or 'primary' (an action that is not destructive).
 *  - `title`, `recordType` (what kind of record, e.g. "Campaign"), `recordName` (shown in bold before the action).
 *  - `message`: sentence under the title. `impacts`: [{ label, count }] records that are affected too, shown as a list.
 *    `consequences`: text or list of texts that say what will happen. `irreversible`: adds "This cannot be undone." (default for 'danger').
 *  - `requireText`: when set, the confirm button works only after this text (the record name) is typed.
 *  - `confirmLabel` / `cancelLabel`: button texts.
 *  - `onConfirm`: async function that does the work (the API call); it must throw (reject) when the request failed. Its result is
 *    given to `successMessage` when that is a function.
 *  - `successMessage`: text (or function of the result) for the success toast. `onClose`: called to close the dialog.
 * Used in: ./DeleteConfirmationModal.jsx, ./useConfirmation.jsx.
 */
export default function ConfirmationModal({
  tone = 'primary',
  title,
  recordType = '',
  recordName = '',
  message = '',
  impacts = [],
  consequences = [],
  irreversible = tone === 'danger',
  requireText = '',
  confirmLabel,
  cancelLabel,
  onConfirm,
  successMessage = '',
  onClose,
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const bodyId = useId()
  const dialogRef = useRef(null)
  const safeButtonRef = useRef(null)
  const inputRef = useRef(null)
  // Set the moment the confirm button is used (a ref, so two clicks in the same moment run the request once).
  const runningRef = useRef(false)
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')

  const danger = tone === 'danger'
  const Icon = danger ? TriangleAlert : CircleHelp
  const reasons = Array.isArray(consequences) ? consequences : [consequences]
  const confirmed = !requireText || typed.trim() === requireText.trim()

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  // Focus: the field to type in, else Cancel (the safe choice); the previous focus comes back when the dialog closes.
  useEffect(() => {
    const before = document.activeElement
    ;(inputRef.current ?? safeButtonRef.current)?.focus()
    return () => {
      if (before?.isConnected) before.focus?.()
    }
  }, [])

  // Escape cancels and Tab stays inside. Listens in the capture phase so a dialog opened from another dialog (the article editor,
  // the category list) does not also close that one.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.preventDefault()
        if (!busyRef.current) onClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)]
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  /**
   * Runs the action. Repeated clicks are ignored while it runs; on success the toast shows and the dialog closes, on failure the
   * dialog stays open with the reason. Used in: this file (form submit).
   */
  const run = async () => {
    if (runningRef.current || !confirmed) return
    runningRef.current = true
    setBusy(true)
    setError('')
    try {
      const result = await onConfirm()
      if (successMessage) successToast(typeof successMessage === 'function' ? successMessage(result) : successMessage)
      onClose()
    } catch (failure) {
      runningRef.current = false
      setBusy(false)
      if (!isAbortError(failure)) setError(t(getErrorMessage(failure)))
    }
  }

  const onSubmit = (event) => {
    event.preventDefault()
    run()
  }

  // The dim background cancels too, unless the request is running; clicks inside the box stay inside.
  return createPortal(
    <div className="confirm-backdrop" onMouseDown={(event) => (event.stopPropagation(), !busy && onClose())}>
      <form
        ref={dialogRef}
        className="confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        aria-busy={busy}
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
        noValidate
      >
        <div className="confirm-head">
          <span className={danger ? 'confirm-icon is-danger' : 'confirm-icon'} aria-hidden="true">
            <Icon size={22} />
          </span>
          <div>
            <h2 id={titleId}>{title}</h2>
            {recordType && <span className="confirm-kind">{recordType}</span>}
          </div>
        </div>

        <div className="confirm-body" id={bodyId}>
          {message && <p>{message}</p>}
          {recordName && <p className="confirm-record">{recordName}</p>}

          {impacts.length > 0 && (
            <div className="confirm-impact">
              <strong>{t('confirmModal.alsoAffected')}</strong>
              <ul>
                {impacts.map(({ label, count }) => (
                  <li key={label}>
                    <span className="confirm-count">{count}</span> {label}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {reasons.filter(Boolean).length > 0 && (
            <ul className="confirm-reasons">
              {reasons.filter(Boolean).map((reason, index) => (
                <li key={index}>{reason}</li>
              ))}
            </ul>
          )}
          {irreversible && <p className="confirm-irreversible">{t('confirmModal.irreversible')}</p>}

          {requireText && (
            <label className="confirm-type">
              <span>{t('confirmModal.typeToConfirm', { name: requireText })}</span>
              <input
                ref={inputRef}
                className="input"
                value={typed}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                aria-label={t('confirmModal.typeToConfirm', { name: requireText })}
                onChange={(event) => setTyped(event.target.value)}
              />
            </label>
          )}

          {error && (
            <p className="confirm-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="confirm-actions">
          <button ref={safeButtonRef} type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
            {cancelLabel ?? t('common.cancel')}
          </button>
          <button type="submit" className={danger ? 'btn confirm-danger' : 'btn btn-primary'} disabled={busy || !confirmed}>
            {busy && <ButtonSpinner />}
            <span>{confirmLabel ?? t('common.confirm')}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
