// "Notifications" section of My profile: sound on/off, tone, which chats it plays for, a sample button and the
// browser's desktop-notification permission. Saved choices apply at once (AdminLayout reads them from the store).
// Styled by ./profile.css. Rendered by ./Profile.jsx.
import { useState } from 'react'
import { BellRing, Volume2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { notificationPermission, requestNotificationPermission } from 'helpers/desktopNotification'
import { playTone, unlockAudio } from 'helpers/notificationSound'
import { updatePreferences } from 'store/thunks/authThunk'
import { successToast } from 'utils/toastMessage'
import ProfileSectionHead from './ProfileSectionHead'

// Choices for the selects; the values must match the server (helpers/constant.js profile.tones / soundScopes). The labels
// are `profile.tones.<value>` and `profile.scopes.<value>` in locales/en.json. Used in: this file (NotificationSection).
const TONES = ['ding', 'bell', 'chime']
const SCOPES = ['mine', 'mine-and-unassigned', 'all']
// The short text for each browser permission state is `profile.permission.<state>` (granted, denied, unsupported).

/**
 * Notifications card.
 * Used in: ./Profile.jsx.
 */
export default function NotificationSection() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const user = useSelector((store) => store.auth.user)
  const [form, setForm] = useState({ enabled: true, tone: 'ding', when: 'mine-and-unassigned', ...user?.notificationSound })
  const [permission, setPermission] = useState(notificationPermission)
  const [serverError, setServerError] = useState('')
  // Saves this section, one save at a time (`saving` drives the button spinner); a refusal shows under the form.
  const [save, saving] = useAsyncAction(
    async () => {
      await dispatch(
        updatePreferences({
          messageSignature: user.messageSignature ?? '',
          signatureEnabled: Boolean(user.signatureEnabled),
          notificationSound: form,
        }),
      ).unwrap()
      successToast(t('profile.notificationsSaved'))
    },
    { onError: setServerError },
  )

  /**
   * Returns an onChange handler for one field (the switch uses `checked`, the selects `value`).
   * Used in: this file (the three inputs).
   */
  const update = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value
    setForm((current) => ({ ...current, [field]: value }))
    setServerError('')
  }

  /**
   * Plays the selected tone (the click also unlocks browser audio).
   * Used in: this file ("Play sample" button).
   */
  const onSample = () => {
    unlockAudio()
    playTone(form.tone)
  }

  /**
   * Asks the browser for permission to show desktop notifications (must run from a click).
   * Used in: this file ("Enable desktop notifications" button).
   */
  const onEnableDesktop = async () => setPermission(await requestNotificationPermission())

  /**
   * Saves the sound choices (the saved signature is sent unchanged) -> PUT profile/preferences.
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    setServerError('')
    save()
  }

  return (
    <section className="profile-panel" aria-labelledby="profile-notify-title">
      <ProfileSectionHead id="profile-notify-title" icon={BellRing} title={t('profile.notifications')} intro={t('profile.notificationsIntro')} />
      <form className="form profile-form" onSubmit={onSubmit} noValidate>
        <label className="checkbox">
          <input type="checkbox" checked={form.enabled} onChange={update('enabled')} />
          <span>{t('profile.soundToggle')}</span>
        </label>
        <div className="form-row">
          <label className="form-field">
            <span className="form-label">{t('profile.sound')}</span>
            <select className="select" value={form.tone} onChange={update('tone')} disabled={!form.enabled}>
              {TONES.map((tone) => (
                <option key={tone} value={tone}>
                  {t(`profile.tones.${tone}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">{t('profile.playFor')}</span>
            <select className="select" value={form.when} onChange={update('when')}>
              {SCOPES.map((scope) => (
                <option key={scope} value={scope}>
                  {t(`profile.scopes.${scope}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="profile-buttons">
          <button type="button" className="btn btn-outline btn-sm" onClick={onSample} disabled={!form.enabled}>
            <Volume2 size={14} /> {t('profile.playSample')}
          </button>
          {permission === 'default' && (
            <button type="button" className="btn btn-outline btn-sm" onClick={onEnableDesktop}>
              <BellRing size={14} /> {t('profile.enableDesktop')}
            </button>
          )}
        </div>
        {permission !== 'default' && <span className="muted text-sm">{t(`profile.permission.${permission}`)}</span>}
        <span className="muted text-sm">{t('profile.backgroundOnly')}</span>
        {serverError && (
          <span className="field-error" role="alert">
            {t(serverError)}
          </span>
        )}
        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{t('profile.saveNotifications')}</span>
          </button>
        </div>
      </form>
    </section>
  )
}
