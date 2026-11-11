// "Connect email" dialog: the support mailbox the Email inbox reads (IMAP) and answers from (SMTP). Once connected it shows
// the mailbox, when it was last checked and a Disconnect button. The server checks every field and the sign-ins; its
// message is shown when something is refused.
// Styled by ./settings.css (.messenger-* classes are reused). Rendered by pages/admin/settings/Settings.jsx (InboxesTab).
import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { validateEmailSetup } from 'helpers/formValidation'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import { relativeTime } from 'helpers/formatTime'
import { connectEmail, disconnectEmail } from 'store/thunks/channelThunk'
import { successToast } from 'utils/toastMessage'
import { SetupStep } from './MessengerSetupModal'

// Whether a port is normally used with SSL/TLS from the first byte (993 IMAP, 465 SMTP); 143 and 587 start plain and upgrade.
// Other ports keep whatever the person chose. Used in: this file (EmailSetupModal, when a port is edited).
const IMPLICIT_TLS_PORTS = { 993: true, 465: true, 143: false, 587: false }

// Starting values of the form: the usual secure ports. The mailbox password is never pre-filled (the server never sends it).
const defaultsFrom = (email) => ({
  address: email.address ?? '',
  user: email.user && email.user !== email.address ? email.user : '',
  password: '',
  imapHost: email.imapHost ?? '',
  imapPort: String(email.imapPort ?? 993),
  smtpHost: email.smtpHost ?? '',
  smtpPort: String(email.smtpPort ?? 465),
  imapSecure: email.imapSecure ?? true,
  smtpSecure: email.smtpSecure ?? true,
})

/**
 * Email setup dialog. Props: `email` – the email status from GET channels; `onClose`; `onChange(status)` – called with the
 * new full channel status after connecting or disconnecting.
 * Used in: pages/admin/settings/Settings.jsx (InboxesTab "Connect" / "Manage" button).
 */
export default function EmailSetupModal({ email, onClose, onChange }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const [form, setForm] = useState(() => defaultsFrom(email))
  // Runs connect or disconnect, one at a time: `busy` is 'connect' | 'disconnect' while it runs (both buttons disabled).
  const [runBusy, busy] = useAsyncAction((name, work) => work(), { key: (name) => name })

  // Translation key of the problem under each field, set when a submit is blocked.
  const [errors, setErrors] = useState({})

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  // Editing a port also suggests the matching SSL/TLS setting for the well-known ports; the box can still be changed after.
  const updatePort = (field, secureField) => (event) => {
    const port = event.target.value
    setForm((current) => ({ ...current, [field]: port, [secureField]: IMPLICIT_TLS_PORTS[port] ?? current[secureField] }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Checks the fields (a blocked submit sends nothing), then sends the settings to the server, which signs in over IMAP and
   * SMTP before saving them.
   * Used in: this file (form onSubmit).
   */
  const connect = async (event) => {
    event.preventDefault()
    if (busy) return
    const nextErrors = validateEmailSetup(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    runBusy('connect', async () => {
      const status = await dispatch(
        connectEmail({
          address: form.address,
          user: form.user,
          password: form.password,
          imapHost: form.imapHost,
          imapPort: Number(form.imapPort),
          imapSecure: form.imapSecure,
          smtpHost: form.smtpHost,
          smtpPort: Number(form.smtpPort),
          smtpSecure: form.smtpSecure,
        }),
      ).unwrap()
      onChange(status)
      successToast(t('settings.connectedTo', { name: status.email.address }))
      onClose()
    })
  }

  /**
   * Disconnects the mailbox (conversations already imported stay). Used in: this file (Disconnect button).
   */
  const disconnect = async () => {
    runBusy('disconnect', async () => {
      onChange(await dispatch(disconnectEmail()).unwrap())
      successToast(t('settings.email.disconnected'))
      onClose()
    })
  }

  return (
    <Modal title={email.connected ? t('settings.email.inboxTitle') : t('settings.email.connectTitle')} onClose={onClose} wide>
      <div className="email-layout">
      <div className="email-info">
      {email.connected && (
        <div className="messenger-connected">
          <span className="badge badge-green tag-dot">{t('settings.connected')}</span>
          <div>
            <strong>{email.address}</strong>
            <span>
              {email.lastCheckedAt ? t('settings.email.checkedAgo', { time: relativeTime(email.lastCheckedAt) }) : t('settings.email.notChecked')}
              {email.connectedAt && ` · ${t('settings.connectedAgo', { time: relativeTime(email.connectedAt) })}`}
            </span>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={disconnect} disabled={Boolean(busy)}>
            {busy === 'disconnect' && <ButtonSpinner />}
            <span>{t('settings.disconnect')}</span>
          </button>
        </div>
      )}
      {email.connected && email.lastError && (
        <p className="messenger-warning">
          <TriangleAlert size={15} /> {email.lastError}
        </p>
      )}

      <ol className="messenger-steps">
        <li>
          <SetupStep i18nKey="settings.email.step1" />
        </li>
        <li>
          <SetupStep i18nKey="settings.email.step2" />
        </li>
      </ol>
      </div>

      <form className="form email-form" onSubmit={connect} noValidate>
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('settings.email.address')}</span>
            <input className={errors.address ? 'input has-error' : 'input'} type="email" name="address" autoComplete="off" value={form.address} onChange={update('address')} placeholder="support@yourcompany.com" aria-invalid={Boolean(errors.address)} />
            {errors.address && <span className="field-error">{t(errors.address)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{t('settings.email.login')}</span>
            <input className="input" name="user" autoComplete="off" value={form.user} onChange={update('user')} placeholder={t('settings.email.loginPlaceholder')} />
          </label>
        </div>
        <label className="form-field">
          <span className="form-label">{t('settings.email.password')}</span>
          <input className={errors.password ? 'input has-error' : 'input'} type="password" name="password" autoComplete="new-password" value={form.password} onChange={update('password')} placeholder={email.connected ? t('settings.email.passwordAgain') : t('settings.email.appPassword')} aria-invalid={Boolean(errors.password)} />
            {errors.password && <span className="field-error">{t(errors.password)}</span>}
        </label>
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('settings.email.imapHost')}</span>
            <input className={errors.imapHost ? 'input has-error' : 'input'} name="imapHost" value={form.imapHost} onChange={update('imapHost')} placeholder="imap.yourcompany.com" aria-invalid={Boolean(errors.imapHost)} />
            {errors.imapHost && <span className="field-error">{t(errors.imapHost)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{t('settings.email.imapPort')}</span>
            <input className={errors.imapPort ? 'input has-error' : 'input'} name="imapPort" inputMode="numeric" value={form.imapPort} onChange={updatePort('imapPort', 'imapSecure')} aria-invalid={Boolean(errors.imapPort)} />
            {errors.imapPort && <span className="field-error">{t(errors.imapPort)}</span>}
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" name="imapSecure" checked={form.imapSecure} onChange={(event) => setForm((current) => ({ ...current, imapSecure: event.target.checked }))} />
          {t('settings.email.imapSecure')}
        </label>
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('settings.email.smtpHost')}</span>
            <input className={errors.smtpHost ? 'input has-error' : 'input'} name="smtpHost" value={form.smtpHost} onChange={update('smtpHost')} placeholder="smtp.yourcompany.com" aria-invalid={Boolean(errors.smtpHost)} />
            {errors.smtpHost && <span className="field-error">{t(errors.smtpHost)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{t('settings.email.smtpPort')}</span>
            <input className={errors.smtpPort ? 'input has-error' : 'input'} name="smtpPort" inputMode="numeric" value={form.smtpPort} onChange={updatePort('smtpPort', 'smtpSecure')} aria-invalid={Boolean(errors.smtpPort)} />
            {errors.smtpPort && <span className="field-error">{t(errors.smtpPort)}</span>}
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" name="smtpSecure" checked={form.smtpSecure} onChange={(event) => setForm((current) => ({ ...current, smtpSecure: event.target.checked }))} />
          {t('settings.email.smtpSecure')}
        </label>
        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>
            {busy === 'connect' && <ButtonSpinner />}
            <span>{email.connected ? t('settings.email.saveCheck') : t('settings.email.connectMailbox')}</span>
          </button>
        </div>
      </form>
      </div>
    </Modal>
  )
}
