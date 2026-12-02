// Settings page (admin only): tabs for the General workspace settings (name, language, auto-resolve), connected
// Inboxes (channels), Team members and Quick replies. Personal details live on the My profile page.
// Styled by ./settings.css (+ shared tabs/form styles).
// Rendered by src/routes/index.jsx at urls.settings ('/admin/settings') inside AdminLayout.
import { useEffect, useState } from 'react'
import { Camera, Mail, MessageCircle, MessagesSquare, Phone, Plus } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { Link } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { normalizeRole, urls } from 'routes/url'
import { fetchChannels } from 'store/thunks/channelThunk'
import { EMAIL_REGEX } from 'utils/constants/regexVariables'
import { validationMessage } from 'utils/constants/validationMessage'
import { fetchTeam, inviteAgent, removeAgent } from 'store/thunks/teamThunk'
import { errorToast, successToast } from 'utils/toastMessage'
import GeneralTab from './GeneralTab'
import EmailSetupModal from './EmailSetupModal'
import MessengerSetupModal from './MessengerSetupModal'
import MetaChannelSetupModal from './MetaChannelSetupModal'
import QuickRepliesTab from './QuickRepliesTab'
import WhatsappTemplatesModal from './WhatsappTemplatesModal'
import './settings.css'

// Settings tabs (label: translation key). Used in: this file (Settings tab bar and tab body switch).
const TABS = [
  { id: 'general', label: 'settings.tabs.general' },
  { id: 'inboxes', label: 'settings.tabs.inboxes' },
  { id: 'team', label: 'admin.nav.team' },
  { id: 'quick-replies', label: 'quickReplies.title' },
]

// Inbox channels shown in the Inboxes tab; the name is `channels.<id>` and the detail `settings.inboxes.<id>` in
// locales/en.json. A `comingSoon` one has no integration yet (none at the moment). Used in: this file (InboxesTab).
const CHANNELS = [
  { id: 'website', icon: MessageCircle },
  { id: 'messenger', icon: MessagesSquare },
  { id: 'whatsapp', icon: Phone },
  { id: 'email', icon: Mail },
  { id: 'instagram', icon: Camera },
]

/**
 * Inboxes tab: real status from GET channels. Website live chat is always on; Messenger opens MessengerSetupModal
 * to connect / manage a Facebook Page; Instagram and WhatsApp open MetaChannelSetupModal (a connected WhatsApp number also
 * has Templates, WhatsappTemplatesModal); Email opens EmailSetupModal for the support mailbox.
 * Used in: this file (Settings, when the "Inboxes" tab is active).
 */
function InboxesTab() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Channel status from the server (null while loading).
  const [channels, setChannels] = useState(null)
  // True while the Messenger setup dialog is open.
  const [showMessenger, setShowMessenger] = useState(false)
  // True while the Email setup dialog is open.
  const [showEmail, setShowEmail] = useState(false)
  // 'instagram' | 'whatsapp' while that channel's setup dialog is open, else null.
  const [metaChannel, setMetaChannel] = useState(null)
  // True while the WhatsApp templates dialog is open.
  const [showTemplates, setShowTemplates] = useState(false)

  // Load the channel status when the tab opens; switching tabs before it arrives cancels it.
  useEffect(() => {
    const request = dispatch(fetchChannels())
    request
      .unwrap()
      .then(setChannels)
      .catch((message) => errorToast(message))
    return () => request.abort()
  }, [dispatch])

  const messenger = channels?.messenger
  const email = channels?.email
  const instagram = channels?.instagram
  const whatsapp = channels?.whatsapp

  return (
    <div className="settingsList">
      {CHANNELS.map(({ id, icon: Icon, comingSoon }) => {
        const name = t(`channels.${id}`)
        const detail = t(`settings.inboxes.${id}`)
        const connected =
          id === 'website' ||
          (id === 'messenger' && messenger?.connected) ||
          (id === 'instagram' && instagram?.connected) ||
          (id === 'whatsapp' && whatsapp?.connected) ||
          (id === 'email' && email?.connected)
        return (
          <div key={id} className="settingsItem">
            <span className="featureCardIcon">
              <Icon size={18} />
            </span>
            <div>
              <strong>{name}</strong>
              <span>
                {id === 'messenger' && messenger?.connected
                  ? `${detail} · ${messenger.pageName}`
                  : id === 'instagram' && instagram?.connected
                    ? `${detail} · ${instagram.username ? `@${instagram.username}` : instagram.pageName}`
                    : id === 'whatsapp' && whatsapp?.connected
                      ? `${detail} · ${whatsapp.displayPhone ?? whatsapp.phoneNumberId}`
                      : id === 'email' && email?.connected
                        ? `${detail} · ${email.address}`
                        : detail}
              </span>
            </div>
            {connected && <span className="badge badgeGreen tagDot">{t('settings.connected')}</span>}
            {comingSoon && <span className="badge">{t('common.comingSoon')}</span>}
            {id === 'messenger' && (
              <button
                type="button"
                className="btn btnOutline btnSm"
                disabled={!messenger}
                onClick={() => setShowMessenger(true)}
              >
                {messenger?.connected ? t('settings.manage') : t('settings.connect')}
              </button>
            )}
            {id === 'whatsapp' && whatsapp?.connected && (
              <button type="button" className="btn btnOutline btnSm" onClick={() => setShowTemplates(true)}>
                {t('settings.templates')}
              </button>
            )}
            {(id === 'instagram' || id === 'whatsapp') && (
              <button
                type="button"
                className="btn btnOutline btnSm"
                disabled={!channels?.[id]}
                onClick={() => setMetaChannel(id)}
              >
                {channels?.[id]?.connected ? t('settings.manage') : t('settings.connect')}
              </button>
            )}
            {id === 'email' && (
              <button type="button" className="btn btnOutline btnSm" disabled={!email} onClick={() => setShowEmail(true)}>
                {email?.connected ? t('settings.manage') : t('settings.connect')}
              </button>
            )}
          </div>
        )
      })}
      {showMessenger && messenger && (
        <MessengerSetupModal messenger={messenger} onClose={() => setShowMessenger(false)} onChange={setChannels} />
      )}
      {metaChannel && channels?.[metaChannel] && (
        <MetaChannelSetupModal
          key={metaChannel}
          channel={metaChannel}
          status={channels[metaChannel]}
          onClose={() => setMetaChannel(null)}
          onChange={setChannels}
        />
      )}
      {showEmail && email && <EmailSetupModal email={email} onClose={() => setShowEmail(false)} onChange={setChannels} />}
      {showTemplates && whatsapp?.connected && <WhatsappTemplatesModal onClose={() => setShowTemplates(false)} />}
    </div>
  )
}

/**
 * Team tab: invite an inbox agent by email (mobile is saved, not used to sign in) and remove agents.
 * Used in: this file (Settings, when the "Team" tab is active).
 */
function TeamTab() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const user = useSelector((store) => store.auth.user)
  // The remove dialog (components/shared/ConfirmationModal).
  const { confirmDelete, dialog } = useConfirmation()
  const [team, setTeam] = useState([])
  const [form, setForm] = useState({ name: '', email: '', phone: '' })
  const [errors, setErrors] = useState({})

  useEffect(() => {
    let active = true
    const request = dispatch(fetchTeam())
    request
      .unwrap()
      .then((members) => {
        if (active) setTeam(members)
      })
      .catch((message) => errorToast(message))
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch])

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Validates name and email, then invites the agent. The server emails a password-setup code.
   * Used in: this file (invite form onSubmit).
   */
  const onInvite = (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (form.name.trim().length < 2) nextErrors.name = validationMessage.enterName
    if (!EMAIL_REGEX.test(form.email)) nextErrors.email = validationMessage.validEmail
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    invite()
  }

  // Sends the invite (one at a time; `saving` drives the button spinner). Used in: this file (onInvite).
  const [invite, saving] = useAsyncAction(async () => {
    const member = await dispatch(
      inviteAgent(withKey({ name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() })),
    ).unwrap()
    renew()
    setTeam((current) => [...current, member].sort((a, b) => a.name.localeCompare(b.name)))
    setForm({ name: '', email: '', phone: '' })
    successToast(t('settings.team.invited'))
  })

  /**
   * Opens the remove dialog for an agent (admins are not removable): once confirmed they can no longer sign in.
   * Used in: this file (Remove button on an agent row).
   */
  const onRemove = (member) =>
    confirmDelete({
      title: t('settings.team.removeTitle'),
      recordType: t('settings.team.recordType'),
      recordName: member.name,
      consequences: [t('settings.team.removeConsequence')],
      confirmLabel: t('common.remove'),
      onConfirm: async () => {
        await dispatch(removeAgent(member.id)).unwrap()
        setTeam((current) => current.filter((item) => item.id !== member.id))
      },
      successMessage: t('settings.team.removed'),
    })

  return (
    <div className="settingsList">
      <p className="textSm muted settingsTeamLink">
        <Trans i18nKey="settings.team.manageHint" components={{ link: <Link to={urls.team} className="link" /> }} />
      </p>
      <form className="form settingsForm settingsInviteForm" onSubmit={onInvite} noValidate>
        <div className="formRow">
          <label className="formField">
            <span className="formLabel">{t('common.name')}</span>
            <input className={errors.name ? 'input hasError' : 'input'} value={form.name} onChange={update('name')} placeholder={t('settings.team.namePlaceholder')} />
            {errors.name && <span className="fieldError">{t(errors.name)}</span>}
          </label>
          <label className="formField">
            <span className="formLabel">{t('common.email')}</span>
            <input type="email" className={errors.email ? 'input hasError' : 'input'} value={form.email} onChange={update('email')} placeholder="agent@example.com" />
            {errors.email && <span className="fieldError">{t(errors.email)}</span>}
          </label>
        </div>
        <label className="formField">
          <span className="formLabel">{t('common.mobile')}</span>
          <input type="tel" className="input" value={form.phone} onChange={update('phone')} placeholder={t('common.optional')} />
        </label>
        <button type="submit" className="btn btnPrimary settingsInvite" disabled={saving}>
          {saving ? <ButtonSpinner /> : <Plus size={16} />}
          <span>{t('settings.team.invite')}</span>
        </button>
      </form>
      {team.map((member) => (
        <div className="settingsItem" key={member.id}>
          <Avatar name={member.name} />
          <div>
            <strong>{member.name}</strong>
            <span>
              {member.email}
              {member.phone ? ` · ${member.phone}` : ''}
            </span>
          </div>
          <span className="badge">{t(`roles.${normalizeRole(member.role)}`, { defaultValue: normalizeRole(member.role) })}</span>
          {member.role === 'agent' && member.id !== user?.id && (
            <button type="button" className="btn btnDanger btnSm" onClick={() => onRemove(member)}>
              <span>{t('common.remove')}</span>
            </button>
          )}
        </div>
      ))}
      {dialog}
    </div>
  )
}

/**
 * Settings page component: header plus a tab bar that switches between GeneralTab, InboxesTab, TeamTab and QuickRepliesTab.
 * Used in: routes/index.jsx (lazy-loaded route for urls.settings).
 */
export default function Settings() {
  const { t } = useTranslation()
  // Currently selected tab id ('general' | 'inboxes' | 'team' | 'quick-replies').
  const [tab, setTab] = useState('general')

  return (
    <div className="page">
      {/* Section: page header */}
      <div className="pageHeader">
        <div>
          <h1>{t('admin.nav.settings')}</h1>
          <p>{t('settings.subtitle')}</p>
        </div>
      </div>
      {/* Section: tab bar + active tab content */}
      <div className="card">
        <div className="tabs settingsTabs" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'isActive' : ''}
              onClick={() => setTab(item.id)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <div className="settingsBody">
          {tab === 'general' && <GeneralTab />}
          {tab === 'inboxes' && <InboxesTab />}
          {tab === 'team' && <TeamTab />}
          {tab === 'quick-replies' && <QuickRepliesTab />}
        </div>
      </div>
    </div>
  )
}
