// "Connect Instagram" / "Connect WhatsApp" dialog: step-by-step Meta setup (webhook URL + verify token to copy) and a form for
// the keys. Once connected it shows the account and a Disconnect button. One component for both channels; CHANNEL_SETUP below
// holds what differs (texts, form fields, thunks).
// Styled by ./settings.css (.messenger-*). Rendered by pages/admin/settings/Settings.jsx (InboxesTab).
import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import { relativeTime } from 'helpers/formatTime'
import { connectInstagram, connectWhatsapp, disconnectInstagram, disconnectWhatsapp } from 'store/thunks/channelThunk'
import { successToast, warningToast } from 'utils/toastMessage'
import { CopyField, SetupStep } from './MessengerSetupModal'

// What differs between the two channels. `fields` are the inputs of the form (same names the server expects, labels are
// translation keys), `steps` the translation keys of the numbered instructions (after the shared first step), `summary(t, status)`
// the connected line. Used in: this file (MetaChannelSetupModal).
const CHANNEL_SETUP = {
  instagram: {
    name: 'Instagram',
    connect: connectInstagram,
    disconnect: disconnectInstagram,
    submitLabel: 'settings.meta.connectAccount',
    fields: [
      { name: 'pageAccessToken', label: 'settings.messenger.pageToken', placeholder: 'EAAB…', secret: true },
      { name: 'appSecret', label: 'settings.appSecret', secret: true },
    ],
    summary: (t, status) => ({
      title: status.username ? `@${status.username}` : t('settings.meta.instagramAccount'),
      detail: t('settings.meta.viaPage', { page: status.pageName ?? status.pageId }),
    }),
    steps: ['settings.meta.instagram1', 'settings.meta.instagram2', 'settings.meta.instagram3', 'settings.meta.instagram4'],
  },
  whatsapp: {
    name: 'WhatsApp',
    connect: connectWhatsapp,
    disconnect: disconnectWhatsapp,
    submitLabel: 'settings.meta.connectNumber',
    fields: [
      { name: 'phoneNumberId', label: 'settings.meta.phoneNumberId', placeholder: '1090000000000000' },
      { name: 'wabaId', label: 'settings.meta.wabaId', placeholder: '1080000000000000' },
      { name: 'accessToken', label: 'settings.meta.accessToken', placeholder: 'EAAB…', secret: true },
      { name: 'appSecret', label: 'settings.appSecret', secret: true },
    ],
    summary: (t, status) => ({
      title: status.displayPhone || t('settings.meta.whatsappNumber'),
      detail: [status.verifiedName, status.phoneNumberId && t('settings.meta.phoneNumberIdValue', { id: status.phoneNumberId })]
        .filter(Boolean)
        .join(' · '),
    }),
    steps: ['settings.meta.whatsapp1', 'settings.meta.whatsapp2', 'settings.meta.whatsapp3', 'settings.meta.whatsapp4'],
  },
}

/**
 * Setup dialog for one Meta channel. Props: `channel` – 'instagram' | 'whatsapp'; `status` – that channel's status from GET
 * channels; `onClose`; `onChange(status)` – called with the new full channel status after connecting or disconnecting.
 * Used in: pages/admin/settings/Settings.jsx (InboxesTab "Connect" / "Manage" buttons).
 */
export default function MetaChannelSetupModal({ channel, status, onClose, onChange }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const setup = CHANNEL_SETUP[channel]
  // Values typed by the user (never pre-filled; the server does not send secrets back).
  const [form, setForm] = useState(() => Object.fromEntries(setup.fields.map((field) => [field.name, ''])))
  // Runs connect or disconnect, one at a time: `busy` is 'connect' | 'disconnect' while it runs (both buttons disabled).
  const [runBusy, busy] = useAsyncAction((name, work) => work(), { key: (name) => name })
  const summary = status.connected ? setup.summary(t, status) : null

  /**
   * Sends the keys to the server (which checks them with Meta and subscribes the webhook).
   * Used in: this file (form onSubmit).
   */
  const connect = async (event) => {
    event.preventDefault()
    const empty = setup.fields.find((field) => !form[field.name].trim())
    if (empty) return warningToast(t('settings.meta.enterField', { field: t(empty.label) }))
    runBusy('connect', async () => {
      const next = await dispatch(setup.connect(form)).unwrap()
      onChange(next)
      successToast(t('settings.channelConnected', { name: setup.name }))
      onClose()
    })
  }

  /**
   * Disconnects the channel. Used in: this file (Disconnect button).
   */
  const disconnect = async () => {
    runBusy('disconnect', async () => {
      onChange(await dispatch(setup.disconnect()).unwrap())
      successToast(t('settings.channelDisconnected', { name: setup.name }))
      onClose()
    })
  }

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))
  return (
    <Modal title={status.connected ? setup.name : t('settings.connectName', { name: setup.name })} onClose={onClose} wide>
      <div className="email-layout">
      <div className="email-info">
      {summary && (
        <div className="messenger-connected">
          <span className="badge badge-green tag-dot">{t('settings.connected')}</span>
          <div>
            <strong>{summary.title}</strong>
            <span>
              {summary.detail}
              {status.connectedAt && ` · ${t('settings.connectedAgo', { time: relativeTime(status.connectedAt) })}`}
            </span>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={disconnect} disabled={Boolean(busy)}>
            {busy === 'disconnect' && <ButtonSpinner />}
            <span>{t('settings.disconnect')}</span>
          </button>
        </div>
      )}

      <ol className="messenger-steps">
        <li>
          <SetupStep i18nKey="settings.messenger.step1" />
          {!status.webhookUrl && (
            <p className="messenger-warning">
              <TriangleAlert size={15} /> {t('settings.messenger.noPublicUrl')}
            </p>
          )}
        </li>
        {setup.steps.map((step, index) => (
          <li key={step}>
            <SetupStep i18nKey={step} />
            {index === 1 && (
              <>
                {status.webhookUrl && <CopyField label={t('settings.callbackUrl')} value={status.webhookUrl} />}
                <CopyField label={t('settings.verifyToken')} value={status.verifyToken} />
              </>
            )}
          </li>
        ))}
      </ol>
      </div>

      <form className="form email-form" onSubmit={connect} noValidate>
        {setup.fields.map((field) => (
          <label className="form-field" key={field.name}>
            <span className="form-label">{t(field.label)}</span>
            <input
              className="input"
              type={field.secret ? 'password' : 'text'}
              autoComplete="off"
              value={form[field.name]}
              onChange={update(field.name)}
              placeholder={field.secret && status.connected ? t('settings.pasteNewValue') : field.placeholder}
            />
          </label>
        ))}
        <div className="btn-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>
            {busy === 'connect' && <ButtonSpinner />}
            <span>{status.connected ? t('settings.updateKeys') : t(setup.submitLabel)}</span>
          </button>
        </div>
      </form>
      </div>
    </Modal>
  )
}
