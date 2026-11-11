// "Connect Facebook Messenger" dialog: step-by-step Meta setup (webhook URL + verify token to copy) and a form for
// the Page access token and app secret. Once connected it shows the Page and a Disconnect button.
// Styled by ./settings.css (.messenger-*). Rendered by pages/admin/settings/Settings.jsx (InboxesTab).
import { useState } from 'react'
import { Copy, TriangleAlert } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import { relativeTime } from 'helpers/formatTime'
import { connectMessenger, disconnectMessenger } from 'store/thunks/channelThunk'
import { errorToast, successToast, warningToast } from 'utils/toastMessage'

// Tags the setup-step translations may use: <b>bold</b>, <em>, <code>code</code> and the <a> link to Meta for Developers.
// Used in: this file (SetupStep).
const STEP_TAGS = {
  b: <strong />,
  em: <em />,
  code: <code />,
  a: <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" />,
}

/**
 * One numbered setup instruction from the translations; <b>, <em>, <code> and <a> in the text become formatting.
 * Used in: this file, pages/admin/settings/MetaChannelSetupModal.jsx and EmailSetupModal.jsx.
 */
export function SetupStep({ i18nKey }) {
  return <Trans i18nKey={i18nKey} components={STEP_TAGS} />
}

/**
 * Read-only value with a Copy button (webhook URL, verify token).
 * Used in: this file (setup step 2) and pages/admin/settings/MetaChannelSetupModal.jsx.
 */
export function CopyField({ label, value }) {
  const { t } = useTranslation()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      successToast(t('settings.copied', { label }))
    } catch {
      errorToast(t('settings.copyFailed'))
    }
  }
  return (
    <div className="messenger-copy">
      <span className="form-label">{label}</span>
      <div>
        <code>{value}</code>
        <button type="button" className="icon-btn" aria-label={t('settings.copy', { label })} onClick={copy}>
          <Copy size={15} />
        </button>
      </div>
    </div>
  )
}

/**
 * Messenger setup dialog. Props: `messenger` – status from GET channels; `onClose`; `onChange(status)` – called with
 * the new full channel status after connecting or disconnecting.
 * Used in: pages/admin/settings/Settings.jsx (InboxesTab "Connect" / "Manage" button).
 */
export default function MessengerSetupModal({ messenger, onClose, onChange }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Secrets typed by the user (never pre-filled; the server does not send them back).
  const [form, setForm] = useState({ pageAccessToken: '', appSecret: '' })
  // Runs connect or disconnect, one at a time: `busy` is 'connect' | 'disconnect' while it runs (both buttons disabled).
  const [runBusy, busy] = useAsyncAction((name, work) => work(), { key: (name) => name })

  /**
   * Sends the token + secret to the server (which checks them with Meta and subscribes the Page).
   * Used in: this file (form onSubmit).
   */
  const connect = async (event) => {
    event.preventDefault()
    if (!form.pageAccessToken.trim() || !form.appSecret.trim()) return warningToast(t('settings.messenger.missingKeys'))
    runBusy('connect', async () => {
      const status = await dispatch(connectMessenger(form)).unwrap()
      onChange(status)
      successToast(t('settings.connectedTo', { name: status.messenger.pageName }))
      onClose()
    })
  }

  /**
   * Disconnects the Page. Used in: this file (Disconnect button).
   */
  const disconnect = async () => {
    runBusy('disconnect', async () => {
      onChange(await dispatch(disconnectMessenger()).unwrap())
      successToast(t('settings.messenger.disconnected'))
      onClose()
    })
  }

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))

  return (
    <Modal title={messenger.connected ? 'Facebook Messenger' : t('settings.messenger.connectTitle')} onClose={onClose} wide>
      <div className="email-layout">
      <div className="email-info">
      {messenger.connected && (
        <div className="messenger-connected">
          <span className="badge badge-green tag-dot">{t('settings.connected')}</span>
          <div>
            <strong>{messenger.pageName}</strong>
            <span>
              {t('settings.messenger.pageId', { id: messenger.pageId })}
              {messenger.connectedAt && ` · ${t('settings.connectedAgo', { time: relativeTime(messenger.connectedAt) })}`}
            </span>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={disconnect} disabled={Boolean(busy)}>
            {busy === 'disconnect' && <ButtonSpinner />}
            <span>{t('settings.disconnect')}</span>
          </button>
        </div>
      )}

      {/* Setup steps: settings.messenger.step1-4 in locales/en.json (<b>, <code> and <a> mark the formatted parts) */}
      <ol className="messenger-steps">
        <li>
          <SetupStep i18nKey="settings.messenger.step1" />
          {!messenger.webhookUrl && (
            <p className="messenger-warning">
              <TriangleAlert size={15} /> {t('settings.messenger.noPublicUrl')}
            </p>
          )}
        </li>
        <li>
          <SetupStep i18nKey="settings.messenger.step2" />
          {messenger.webhookUrl && <CopyField label={t('settings.callbackUrl')} value={messenger.webhookUrl} />}
          <CopyField label={t('settings.verifyToken')} value={messenger.verifyToken} />
        </li>
        <li>
          <SetupStep i18nKey="settings.messenger.step3" />
        </li>
        <li>
          <SetupStep i18nKey="settings.messenger.step4" />
        </li>
      </ol>
      </div>

      <form className="form email-form" onSubmit={connect} noValidate>
        <label className="form-field">
          <span className="form-label">{t('settings.messenger.pageToken')}</span>
          <input
            className="input"
            type="password"
            autoComplete="off"
            value={form.pageAccessToken}
            onChange={update('pageAccessToken')}
            placeholder={messenger.connected ? t('settings.pasteNewToken') : 'EAAB…'}
          />
        </label>
        <label className="form-field">
          <span className="form-label">{t('settings.appSecret')}</span>
          <input className="input" type="password" autoComplete="off" value={form.appSecret} onChange={update('appSecret')} />
        </label>
        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>
            {busy === 'connect' && <ButtonSpinner />}
            <span>{messenger.connected ? t('settings.updateKeys') : t('settings.messenger.connectPage')}</span>
          </button>
        </div>
      </form>
      </div>
    </Modal>
  )
}
