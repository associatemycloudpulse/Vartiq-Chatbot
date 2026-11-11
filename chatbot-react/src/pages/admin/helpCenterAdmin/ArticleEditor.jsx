// Article editor modal: create a new help center article or edit an existing one (title, category, status, content),
// preview it as visitors will see it, or delete it.
// No own CSS file: uses shared form/button styles from assets/css/style.css inside components/shared/Modal/Modal.
// Rendered by pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx ("New article" button or clicking a table row).
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { deleteArticle, saveArticle } from 'store/thunks/helpCenterThunk'
import { validationMessage } from 'utils/constants/validationMessage'
import { errorToast, successToast } from 'utils/toastMessage'

/**
 * Modal form for an article. `article` is {} for a new article or an existing article object;
 * `categories` fills the category select; `onClose` closes the modal.
 * Used in: pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx (shown while `editing` is set).
 */
export default function ArticleEditor({ article, categories, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  // True while saveArticle is in flight (store/slices/helpCenterSlice.js). Disables the submit button.
  const saving = useSelector((store) => store.helpCenter.saving)
  // No id means we are creating a new article.
  const isNew = !article.id
  // Form values, pre-filled from the article; body paragraphs are joined with blank lines for the textarea.
  const [form, setForm] = useState({
    title: article.title ?? '',
    categoryId: article.categoryId ?? '',
    body: (article.body ?? []).join('\n\n'),
    status: article.status ?? 'draft',
  })
  // Per-field validation messages.
  const [errors, setErrors] = useState({})
  // Which tab is open: the form ('edit') or how the article will look to visitors ('preview').
  const [tab, setTab] = useState('edit')
  // The delete dialog (components/shared/ConfirmationModal).
  const { confirmDelete, dialog } = useConfirmation()
  // Selected category, falling back to the first category for new articles.
  const categoryId = form.categoryId || categories[0]?.id || ''

  /**
   * Returns an onChange handler for one field: stores the new value and clears that field's error.
   * Used in: this file (title input, category/status selects, content textarea).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Validates title + content, then dispatches the saveArticle thunk -> POST pathObj.SAVE_ARTICLE ('help-center/articles/save')
   * (edits also send id and views). Shows a toast and closes the modal on success.
   * Used in: this file (form onSubmit / "Create article" / "Save changes" button).
   */
  const onSubmit = async (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (!form.title.trim()) nextErrors.title = validationMessage.enterTitle
    if (!form.body.trim()) nextErrors.body = validationMessage.enterBody
    else if (form.body.trim().length < 10) nextErrors.body = validationMessage.bodyTooShort
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    try {
      const fields = { ...form, categoryId }
      const payload = isNew ? fields : { ...fields, id: article.id, views: article.views }
      await dispatch(saveArticle(withKey(payload))).unwrap()
      renew()
      successToast(isNew ? t('hcAdmin.editor.created') : t('hcAdmin.editor.updated'))
      onClose()
    } catch (message) {
      errorToast(message)
    }
  }

  /**
   * Opens the delete dialog for the article; once it is deleted the editor closes.
   * Used in: this file (Delete button, existing articles only).
   */
  const onDelete = () =>
    confirmDelete({
      recordType: t('hcAdmin.editor.recordType'),
      recordName: article.title,
      consequences: [t('hcAdmin.editor.deleteConsequence')],
      confirmLabel: t('hcAdmin.editor.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteArticle({ articleId: article.id })).unwrap()
        onClose()
      },
      successMessage: t('hcAdmin.editor.deleted'),
    })

  // The content as visitors read it: one paragraph per line (the server splits on new lines the same way).
  const paragraphs = form.body.split(/\n+/).map((line) => line.trim()).filter(Boolean)

  return (
    <Modal title={isNew ? t('hcAdmin.newArticle') : t('hcAdmin.editor.editTitle')} onClose={onClose}>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'is-active' : ''} onClick={() => setTab('edit')}>
          {t('common.edit')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'preview'} className={tab === 'preview' ? 'is-active' : ''} onClick={() => setTab('preview')}>
          {t('common.preview')}
        </button>
      </div>
      {tab === 'preview' && (
        <div className="hc-preview" aria-live="polite">
          <h1 className="display-3">{form.title.trim() || t('hcAdmin.editor.untitled')}</h1>
          {paragraphs.length === 0 ? <p className="muted">{t('hcAdmin.editor.nothingToPreview')}</p> : paragraphs.map((text, index) => <p key={index}>{text}</p>)}
        </div>
      )}
      <form className="form" onSubmit={onSubmit} noValidate hidden={tab === 'preview'}>
        {/* Section: title */}
        <label className="form-field">
          <span className="form-label">{t('hcAdmin.title')}</span>
          <input className={errors.title ? 'input has-error' : 'input'} value={form.title} onChange={update('title')} autoFocus />
          {errors.title && <span className="field-error">{t(errors.title)}</span>}
        </label>
        {/* Section: category + status selects */}
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('templates.categoryLabel')}</span>
            <select className="select" value={categoryId} onChange={update('categoryId')}>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">{t('contactPanel.status')}</span>
            <select className="select" value={form.status} onChange={update('status')}>
              <option value="draft">{t('hcAdmin.status.draft')}</option>
              <option value="published">{t('hcAdmin.status.published')}</option>
              <option value="archived">{t('hcAdmin.status.archived')}</option>
            </select>
          </label>
        </div>
        {/* Section: article content */}
        <label className="form-field">
          <span className="form-label">{t('hcAdmin.editor.content')}</span>
          <textarea
            className={errors.body ? 'textarea has-error' : 'textarea'}
            value={form.body}
            onChange={update('body')}
            rows={8}
            placeholder={t('hcAdmin.editor.contentPlaceholder')}
          />
          {errors.body && <span className="field-error">{t(errors.body)}</span>}
        </label>
        {/* Section: Cancel / submit buttons */}
        <div className="btn-row is-end">
          {!isNew && (
            <button type="button" className="btn btn-outline hc-delete" onClick={onDelete} disabled={saving}>
              <span>{t('common.delete')}</span>
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{isNew ? t('hcAdmin.editor.create') : t('common.saveChanges')}</span>
          </button>
        </div>
      </form>
      {dialog}
    </Modal>
  )
}
