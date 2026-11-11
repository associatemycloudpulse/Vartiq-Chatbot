// Category manager modal: add, rename and delete the help center categories that articles are filed under.
// Styled by ./helpCenterAdmin.css (.hc-cat-*) and the shared form / button styles.
// Rendered by pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx ("Categories" button).
import { useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { deleteCategory, saveCategory } from 'store/thunks/helpCenterThunk'
import { successToast, warningToast } from 'utils/toastMessage'

// Longest category name and description the server accepts (validations/schemas.js saveCategory). Used in: this file (inputs).
const NAME_MAX = 60
const DESCRIPTION_MAX = 200

/**
 * Modal listing every category with its article count. `categories` and `articles` come from the help center slice;
 * `onClose` closes the modal. A category can be deleted only while it has no articles (the server checks too).
 * Used in: pages/admin/helpCenterAdmin/HelpCenterAdmin.jsx.
 */
export default function CategoryManager({ categories, articles, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  // Category being renamed ({ id, name, description }) or null, and the "new category" fields.
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState({ name: '', description: '' })
  // Id of the category whose request is running (disables its buttons), or 'new'.
  const [runBusy, busy] = useAsyncAction((key, work) => work(), { key: (key) => key })
  // The delete dialog (components/shared/ConfirmationModal).
  const { confirmDelete, dialog } = useConfirmation()

  /**
   * Number of articles (any status) filed under a category.
   * Used in: this file (row label, delete button).
   */
  const countFor = (id) => articles.filter((article) => article.categoryId === id).length

  /**
   * Saves a new or renamed category through the saveCategory thunk and shows a toast.
   * Used in: this file (add form, rename form).
   */
  const save = async (fields, key) => {
    if (fields.name.trim().length < 2) return warningToast(t('hcAdmin.cat.nameShort'))
    runBusy(key, async () => {
      await dispatch(saveCategory(withKey({ ...fields, name: fields.name.trim(), description: fields.description.trim() }))).unwrap()
      renew()
      successToast(fields.id ? t('hcAdmin.cat.updated') : t('hcAdmin.cat.added'))
      if (fields.id) setEditing(null)
      else setDraft({ name: '', description: '' })
    })
  }

  /**
   * Opens the delete dialog for an empty category (the trash button is off while it has articles).
   * Used in: this file (trash button).
   */
  const remove = (category) =>
    confirmDelete({
      recordType: t('hcAdmin.cat.recordType'),
      recordName: category.name,
      consequences: [t('hcAdmin.cat.deleteConsequence')],
      confirmLabel: t('hcAdmin.cat.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteCategory({ id: category.id })).unwrap()
      },
      successMessage: t('hcAdmin.cat.deleted'),
    })

  return (
    <Modal title={t('hcAdmin.categories')} onClose={onClose}>
      <ul className="hc-cat-list">
        {categories.map((category) => {
          const count = countFor(category.id)
          return editing?.id === category.id ? (
            <li key={category.id} className="hc-cat-row is-editing">
              <input
                className="input"
                value={editing.name}
                maxLength={NAME_MAX}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                aria-label={t('hcAdmin.cat.name')}
                autoFocus
              />
              <input
                className="input"
                value={editing.description}
                maxLength={DESCRIPTION_MAX}
                onChange={(event) => setEditing({ ...editing, description: event.target.value })}
                placeholder={t('hcAdmin.cat.descriptionPlaceholder')}
                aria-label={t('hcAdmin.cat.description')}
              />
              <div className="hc-cat-actions">
                <button type="button" className="icon-btn" aria-label={t('common.save')} disabled={busy === category.id || editing.name.trim().length < 2} onClick={() => save(editing, category.id)}>
                  <Check size={16} />
                </button>
                <button type="button" className="icon-btn" aria-label={t('common.cancel')} onClick={() => setEditing(null)}>
                  <X size={16} />
                </button>
              </div>
            </li>
          ) : (
            <li key={category.id} className="hc-cat-row">
              <div>
                <strong>{category.name}</strong>
                <span className="muted text-sm">
                  {t('hcAdmin.cat.articles', { count })}
                  {category.description ? ` · ${category.description}` : ''}
                </span>
              </div>
              <div className="hc-cat-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('hcAdmin.cat.rename', { name: category.name })}
                  onClick={() => setEditing({ id: category.id, name: category.name, description: category.description ?? '' })}
                >
                  <Pencil size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('common.deleteName', { name: category.name })}
                  title={count ? t('hcAdmin.cat.notEmpty') : t('common.delete')}
                  disabled={count > 0 || busy === category.id}
                  onClick={() => remove(category)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </li>
          )
        })}
        {categories.length === 0 && <li className="muted text-sm">{t('hcAdmin.cat.empty')}</li>}
      </ul>

      {/* Section: add a category */}
      <form
        className="hc-cat-new"
        onSubmit={(event) => {
          event.preventDefault()
          save(draft, 'new')
        }}
      >
        <input
          className="input"
          value={draft.name}
          maxLength={NAME_MAX}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          placeholder={t('hcAdmin.cat.newName')}
          aria-label={t('hcAdmin.cat.newName')}
        />
        <input
          className="input"
          value={draft.description}
          maxLength={DESCRIPTION_MAX}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          placeholder={t('hcAdmin.cat.descriptionPlaceholder')}
          aria-label={t('hcAdmin.cat.newDescription')}
        />
        <button type="submit" className="btn btn-primary" disabled={busy === 'new' || draft.name.trim().length < 2} title={draft.name.trim().length < 2 ? t('hcAdmin.cat.nameShort') : undefined}>
          <Plus size={16} /> {t('hcAdmin.cat.add')}
        </button>
      </form>
      {dialog}
    </Modal>
  )
}
