// Settings → Quick replies: admins create, edit and delete the saved answers agents insert with "/shortcut".
// Styled by ./settings.css (.quick-reply-*) plus shared form / settings-item classes.
// Rendered by pages/admin/settings/Settings.jsx (Quick replies tab).
import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, Zap } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { isAbortError } from 'services/errorHandler'
import { deleteQuickReply, fetchQuickReplies, saveQuickReply } from 'store/thunks/quickReplyThunk'
import { QUICK_REPLY_PLACEHOLDERS } from 'utils/constants/constants'
import { errorToast, successToast } from 'utils/toastMessage'

// Same rule as the server (helpers/constant.js quickReply.shortcutPattern). Used in: this file (validate).
const SHORTCUT_PATTERN = /^[a-z0-9][a-z0-9_-]{1,29}$/
const TEXT_MAX = 2000
const EMPTY_FORM = { id: null, shortcut: '', text: '' }

/**
 * Checks the form and returns { field: translation key } for each problem (empty object = valid); the keys are
 * rendered with { max: TEXT_MAX }.
 * Used in: this file (onSubmit).
 */
function validate({ shortcut, text }) {
  const errors = {}
  if (!SHORTCUT_PATTERN.test(shortcut)) {
    errors.shortcut = 'settings.quick.shortcutInvalid'
  }
  if (!text.trim()) errors.text = 'settings.quick.textEmpty'
  else if (text.length > TEXT_MAX) errors.text = 'settings.quick.textTooLong'
  return errors
}

/**
 * Quick replies tab: form (create / edit) above the list of saved replies.
 * Used in: pages/admin/settings/Settings.jsx.
 */
export default function QuickRepliesTab() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  // The delete dialog (components/shared/ConfirmationModal).
  const { confirmDelete, dialog } = useConfirmation()
  const [replies, setReplies] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})

  // Load the saved replies when the tab opens; switching tabs before they arrive cancels the request.
  useEffect(() => {
    const request = dispatch(fetchQuickReplies())
    request
      .unwrap()
      .then(setReplies)
      .catch((message) => {
        if (isAbortError(message)) return
        setReplies([])
        errorToast(message)
      })
    return () => request.abort()
  }, [dispatch])

  const update = (field) => (event) => {
    const value = field === 'shortcut' ? event.target.value.toLowerCase().replace(/^\/+/, '').replace(/\s/g, '-') : event.target.value
    setForm((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /** Inserts a placeholder at the end of the text. Used in: this file (placeholder chips). */
  const addPlaceholder = (placeholder) => setForm((current) => ({ ...current, text: `${current.text}${placeholder}` }))

  // Saves the form (one save at a time; `saving` drives the button spinner). Used in: this file (onSubmit).
  const [save, saving] = useAsyncAction(async () => {
    const saved = await dispatch(
      saveQuickReply(withKey({ ...(form.id && { id: form.id }), shortcut: form.shortcut, text: form.text.trim() })),
    ).unwrap()
    renew()
    setReplies((current) =>
      [...current.filter((reply) => reply.id !== saved.id), saved].sort((a, b) => a.shortcut.localeCompare(b.shortcut)),
    )
    setForm(EMPTY_FORM)
    successToast(form.id ? t('settings.quick.updated') : t('settings.quick.added'))
  })

  const onSubmit = (event) => {
    event.preventDefault()
    const nextErrors = validate(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    save()
  }

  // Opens the delete dialog for a reply (components/shared/ConfirmationModal).
  const onDelete = (reply) =>
    confirmDelete({
      recordType: t('settings.quick.recordType'),
      recordName: `/${reply.shortcut}`,
      consequences: [t('settings.quick.deleteConsequence')],
      confirmLabel: t('settings.quick.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteQuickReply(reply.id)).unwrap()
        setReplies((current) => current.filter((item) => item.id !== reply.id))
        if (form.id === reply.id) setForm(EMPTY_FORM)
      },
      successMessage: t('settings.quick.deleted'),
    })

  return (
    <div className="settings-list">
      <p className="muted text-sm quick-reply-intro">
        <Trans i18nKey="settings.quick.intro" components={{ code: <code /> }} />
      </p>
      <form className="form settings-form" onSubmit={onSubmit} noValidate>
        <label className="form-field">
          <span className="form-label">{t('settings.quick.shortcut')}</span>
          <div className="quick-reply-shortcut">
            <span aria-hidden="true">/</span>
            <input
              className={errors.shortcut ? 'input has-error' : 'input'}
              value={form.shortcut}
              onChange={update('shortcut')}
              placeholder="refund-policy"
              maxLength={30}
            />
          </div>
          {errors.shortcut && <span className="field-error">{t(errors.shortcut)}</span>}
        </label>
        <label className="form-field">
          <span className="form-label">{t('settings.quick.text')}</span>
          <textarea
            className={errors.text ? 'textarea has-error' : 'textarea'}
            rows={4}
            value={form.text}
            onChange={update('text')}
            maxLength={TEXT_MAX}
            placeholder={t('settings.quick.textPlaceholder', { name: '{{contact_first_name}}' })}
          />
          {errors.text && <span className="field-error">{t(errors.text, { max: TEXT_MAX })}</span>}
        </label>
        <div className="quick-reply-placeholders">
          {QUICK_REPLY_PLACEHOLDERS.map((placeholder) => (
            <button key={placeholder} type="button" className="badge" onClick={() => addPlaceholder(placeholder)}>
              + {placeholder}
            </button>
          ))}
        </div>
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <ButtonSpinner /> : form.id ? <Pencil size={16} /> : <Plus size={16} />}
            <span>{form.id ? t('common.saveChanges') : t('settings.quick.add')}</span>
          </button>
          {form.id && (
            <button type="button" className="btn btn-ghost" onClick={() => setForm(EMPTY_FORM)}>
              {t('common.cancel')}
            </button>
          )}
        </div>
      </form>

      {replies === null && <p className="muted text-sm">{t('settings.quick.loading')}</p>}
      {replies?.length === 0 && (
        <div className="empty-state">
          <Zap />
          <strong>{t('settings.quick.emptyTitle')}</strong>
          <span className="text-sm">{t('settings.quick.emptyText')}</span>
        </div>
      )}
      {replies?.map((reply) => (
        <div className="settings-item" key={reply.id}>
          <code className="quick-reply-code">/{reply.shortcut}</code>
          <div>
            <span className="quick-reply-text">{reply.text}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('settings.quick.edit', { shortcut: reply.shortcut })}
            onClick={() => {
              setForm({ id: reply.id, shortcut: reply.shortcut, text: reply.text })
              setErrors({})
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('settings.quick.delete', { shortcut: reply.shortcut })}
            onClick={() => onDelete(reply)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      {dialog}
    </div>
  )
}
