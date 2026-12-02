// "WhatsApp templates" dialog (Settings → Inboxes → WhatsApp → Templates, admin only): lists the message templates with Meta's review
// state, creates a new text template (sent to Meta for approval), refreshes the states from Meta (Sync) and deletes a template.
// Templates are what WhatsApp allows when the 24-hour reply window has closed; sending one from the inbox is not built yet.
// Styled by ./settings.css (.template-*). Rendered by pages/admin/settings/Settings.jsx (InboxesTab).
import { useEffect, useState } from 'react'
import { CircleAlert, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import {
  createWhatsappTemplate,
  deleteWhatsappTemplate,
  fetchWhatsappTemplates,
  syncWhatsappTemplates,
} from 'store/thunks/channelThunk'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import i18n from 'locales/i18n'
import { successToast, warningToast } from 'utils/toastMessage'
import { previewText, templateName, templateStatus, variableCount } from './templateFormat'

// Language codes Meta expects; each is shown by name in the current UI language (languageName). Used in: this file
// (TemplateForm language field).
const LANGUAGES = ['en', 'en_US', 'en_GB', 'hi', 'es', 'pt_BR', 'fr', 'de', 'ar', 'id']

// Template categories (label: `templates.category.<value>` in locales/en.json). Used in: this file (TemplateForm category field).
const CATEGORIES = ['UTILITY', 'MARKETING']

/**
 * A Meta language code as a name in the UI language: 'en_US' -> "American English" / "अमेरिकी अंग्रेज़ी".
 * Used in: this file (language select).
 */
const languageName = (code) => {
  try {
    return new Intl.DisplayNames([i18n.language], { type: 'language' }).of(code.replace('_', '-')) ?? code
  } catch {
    return code
  }
}

// WhatsApp variables shown literally inside translated texts ({{one}} -> "{{1}}"). Used in: this file (TemplateForm).
const VARIABLES = { one: '{{1}}', two: '{{2}}' }

const BODY_MAX = 1024
const FOOTER_MAX = 60

// Empty form. Used in: this file (TemplateForm initial state).
const EMPTY_FORM = { name: '', language: 'en', category: 'UTILITY', body: '', footer: '', examples: [] }

/**
 * One template in the list: name, language and category, Meta's review state, the message, and why Meta rejected it.
 * `confirming` swaps the Delete button for a "Delete? Yes / No" question. Used in: this file (WhatsappTemplatesModal).
 */
function TemplateRow({ template, busy, confirming, onAskDelete, onCancelDelete, onDelete }) {
  const { t } = useTranslation()
  const status = templateStatus(template.status)
  return (
    <div className="templateRow">
      <div className="templateRowHead">
        <strong>{template.name}</strong>
        <span className={status.badge}>{status.label}</span>
        <span className="templateMeta">
          {template.language} · {template.category.toLowerCase()}
        </span>
        <span className="templateRowActions">
          {confirming ? (
            <>
              <span className="templateMeta">{t('templates.confirmDelete')}</span>
              <button type="button" className="btn btnDanger btnSm" onClick={() => onDelete(template)} disabled={busy}>
                {busy && <ButtonSpinner />}
                <span>{t('common.yesDelete')}</span>
              </button>
              <button type="button" className="btn btnOutline btnSm" onClick={onCancelDelete} disabled={busy}>
                {t('common.no')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="iconBtn teamDanger"
              title={t('templates.delete')}
              aria-label={t('common.deleteName', { name: template.name })}
              onClick={() => onAskDelete(template)}
            >
              <Trash2 size={16} />
            </button>
          )}
        </span>
      </div>
      <p className="templateBody">{template.body}</p>
      {template.footer && <p className="templateNote">{template.footer}</p>}
      {template.rejectionReason && (
        <p className="templateNote isError">
          <CircleAlert size={13} /> {t('templates.rejected', { reason: template.rejectionReason.toLowerCase().replaceAll('_', ' ') })}
        </p>
      )}
      {!template.supported && <p className="templateNote">{t('templates.unsupported')}</p>}
    </div>
  )
}

/**
 * Form for a new template: name, language, category, message with {{1}} variables, footer and one sample value per variable,
 * with a live preview. `onSaved(template)` gets the template Meta accepted; `onCancel` returns to the list.
 * Used in: this file (WhatsappTemplatesModal, "New template").
 */
function TemplateForm({ onSaved, onCancel }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const [form, setForm] = useState(EMPTY_FORM)
  // Runs the submit, one at a time (`busy` drives the spinner).
  const [runBusy, busy] = useAsyncAction((work) => work())
  // One sample value per variable of the message (the field list grows and shrinks as {{n}} variables are typed).
  const count = variableCount(form.body)
  const examples = Array.from({ length: count }, (_, index) => form.examples[index] ?? '')

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }))
  const setExample = (index, value) => set('examples', examples.map((example, i) => (i === index ? value : example)))

  /**
   * Sends the template to Meta for approval. Meta's reason is shown when it refuses it.
   * Used in: this file (form onSubmit).
   */
  const submit = async (event) => {
    event.preventDefault()
    if (!form.name.trim()) return warningToast(t('templates.enterName'))
    if (!form.body.trim()) return warningToast(t('templates.enterBody'))
    runBusy(async () => {
      const template = await dispatch(createWhatsappTemplate(withKey({ ...form, examples }))).unwrap()
      renew()
      successToast(t('templates.sent'))
      onSaved(template)
    })
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <label className="formField">
        <span className="formLabel">{t('templates.name')}</span>
        <input
          className="input"
          value={form.name}
          onChange={(event) => set('name', templateName(event.target.value))}
          placeholder="order_shipped"
          maxLength={100}
          autoComplete="off"
        />
        <span className="templateHint">{t('templates.nameHint')}</span>
      </label>
      <div className="templatePair">
        <label className="formField">
          <span className="formLabel">{t('settings.general.language')}</span>
          <select className="select" value={form.language} onChange={(event) => set('language', event.target.value)}>
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {languageName(code)}
              </option>
            ))}
          </select>
        </label>
        <label className="formField">
          <span className="formLabel">{t('templates.categoryLabel')}</span>
          <select className="select" value={form.category} onChange={(event) => set('category', event.target.value)}>
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {t(`templates.category.${value}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="formField">
        <span className="formLabel">{t('thread.message')}</span>
        <textarea
          className="textarea"
          rows={4}
          value={form.body}
          maxLength={BODY_MAX}
          onChange={(event) => set('body', event.target.value)}
          placeholder={t('templates.bodyPlaceholder', VARIABLES)}
        />
        <span className="templateHint">
          {t('templates.bodyHint', VARIABLES)} {form.body.length}/{BODY_MAX}
        </span>
      </label>
      {examples.map((example, index) => (
        <label className="formField" key={index}>
          <span className="formLabel">{t('templates.sampleFor', { variable: `{{${index + 1}}}` })}</span>
          <input
            className="input"
            value={example}
            onChange={(event) => setExample(index, event.target.value)}
            placeholder={index === 0 ? 'Asha' : '4521'}
            maxLength={100}
            autoComplete="off"
          />
        </label>
      ))}
      {count > 0 && <span className="templateHint">{t('templates.samplesHint')}</span>}
      <label className="formField">
        <span className="formLabel">{t('templates.footer')}</span>
        <input className="input" value={form.footer} onChange={(event) => set('footer', event.target.value)} maxLength={FOOTER_MAX} autoComplete="off" />
      </label>
      {form.body.trim() && (
        <div className="templatePreview" aria-label={t('common.preview')}>
          {previewText(form.body, examples)}
          {form.footer.trim() && <small>{form.footer}</small>}
        </div>
      )}
      <div className="btnRow isEnd">
        <button type="button" className="btn btnOutline" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn btnPrimary" disabled={busy}>
          {busy && <ButtonSpinner />}
          <span>{t('templates.submit')}</span>
        </button>
      </div>
    </form>
  )
}

/**
 * The dialog. Props: `onClose`. Loads the saved templates when it opens; "Sync with Meta" refreshes their review states.
 * Used in: pages/admin/settings/Settings.jsx (InboxesTab, WhatsApp "Templates" button).
 */
export default function WhatsappTemplatesModal({ onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // null while loading; the list afterwards.
  const [templates, setTemplates] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [creating, setCreating] = useState(false)
  // Runs Sync with Meta, one at a time.
  const [runSync, syncing] = useAsyncAction((work) => work())
  // Id of the template whose delete question is open, and of the one being deleted.
  const [confirmId, setConfirmId] = useState(null)
  // Runs one delete at a time; `deletingId` is the template being deleted.
  const [runDelete, deletingId] = useAsyncAction((key, work) => work(), { key: (key) => key })

  useEffect(() => {
    let active = true
    const request = dispatch(fetchWhatsappTemplates())
    request
      .unwrap()
      .then(
        (list) => active && setTemplates(list),
        (message) => active && setLoadError(message),
      )
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch])

  /**
   * Reloads every template and its review state from Meta. Used in: this file (Sync with Meta button).
   */
  const sync = async () => {
    runSync(async () => {
      setTemplates(await dispatch(syncWhatsappTemplates()).unwrap())
      successToast(t('templates.synced'))
    })
  }

  /**
   * Deletes a template at Meta and drops its row. Used in: this file (TemplateRow "Yes, delete").
   */
  const remove = async (template) => {
    runDelete(template.id, async () => {
      await dispatch(deleteWhatsappTemplate(template.id)).unwrap()
      setTemplates((list) => list.filter((row) => row.id !== template.id))
      setConfirmId(null)
      successToast(t('templates.deleted'))
    })
  }

  const saved = (template) => {
    setTemplates((list) => [template, ...(list ?? [])])
    setCreating(false)
  }

  return (
    <Modal title={creating ? t('templates.newTitle') : t('templates.title')} onClose={onClose}>
      {creating ? (
        <TemplateForm onSaved={saved} onCancel={() => setCreating(false)} />
      ) : (
        <>
          <p className="templateIntro">
            {t('templates.intro')}
          </p>
          <div className="templateToolbar">
            <button type="button" className="btn btnOutline btnSm" onClick={sync} disabled={syncing || templates === null}>
              {syncing ? <ButtonSpinner /> : <RefreshCw size={14} />}
              <span>{t('templates.sync')}</span>
            </button>
            <button type="button" className="btn btnPrimary btnSm" onClick={() => setCreating(true)}>
              <Plus size={14} /> {t('templates.new')}
            </button>
          </div>
          {loadError ? (
            <p className="templateNote isError" role="alert">
              <CircleAlert size={13} /> {t(loadError)}
            </p>
          ) : templates === null ? (
            <p className="templateNote">{t('common.loading')}</p>
          ) : templates.length === 0 ? (
            <p className="templateNote">{t('templates.empty')}</p>
          ) : (
            templates.map((template) => (
              <TemplateRow
                key={template.id}
                template={template}
                busy={deletingId === template.id}
                confirming={confirmId === template.id}
                onAskDelete={(row) => setConfirmId(row.id)}
                onCancelDelete={() => setConfirmId(null)}
                onDelete={remove}
              />
            ))
          )}
        </>
      )}
    </Modal>
  )
}
