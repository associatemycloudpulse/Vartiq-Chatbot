// "Reply signature" section of My profile (agents, who answer customers): a short text added under every public reply, with an
// on / off switch and a preview. The server adds it when the reply is sent (services/conversationService.js), never to private notes.
// Styled by ./profile.css. Rendered by ./Profile.jsx.
import { useState } from 'react'
import { PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { updatePreferences } from 'store/thunks/authThunk'
import { successToast } from 'utils/toastMessage'
import ProfileSectionHead from './ProfileSectionHead'

// Longest signature the server keeps (constant.profile.signatureMaxLength). Used in: this file.
const MAX_LENGTH = 500

/**
 * Signature section. Saves through the same endpoint as Notifications, sending the saved sound choices unchanged.
 * Used in: ./Profile.jsx.
 */
export default function SignatureSection() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const user = useSelector((store) => store.auth.user)
  const [enabled, setEnabled] = useState(Boolean(user?.signatureEnabled))
  const [text, setText] = useState(user?.messageSignature ?? '')
  const [serverError, setServerError] = useState('')
  const [save, saving] = useAsyncAction(
    async () => {
      await dispatch(
        updatePreferences({
          messageSignature: text.trim(),
          signatureEnabled: enabled && Boolean(text.trim()),
          notificationSound: { enabled: true, tone: 'ding', when: 'mine-and-unassigned', ...user?.notificationSound },
        }),
      ).unwrap()
      successToast(t('profile.signature.saved'))
    },
    { onError: setServerError },
  )

  const onSubmit = (event) => {
    event.preventDefault()
    setServerError('')
    if (enabled && !text.trim()) {
      setServerError('profile.signature.empty')
      return
    }
    save()
  }

  return (
    <section className="profile-panel" aria-labelledby="profile-signature-title">
      <ProfileSectionHead id="profile-signature-title" icon={PenLine} title={t('profile.signature.title')} intro={t('profile.signature.intro')} />
      <form className="form profile-form" onSubmit={onSubmit} noValidate>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => {
              setEnabled(event.target.checked)
              setServerError('')
            }}
          />
          <span>{t('profile.signature.toggle')}</span>
        </label>
        <label className="form-field">
          <span className="form-label">{t('profile.signature.label')}</span>
          <textarea
            className="input"
            rows={4}
            maxLength={MAX_LENGTH}
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setServerError('')
            }}
            placeholder={t('profile.signature.placeholder')}
          />
          <span className="muted text-sm">{t('profile.signature.count', { count: text.length, max: MAX_LENGTH })}</span>
        </label>
        {enabled && text.trim() && (
          <div className="signature-preview" aria-label={t('profile.signature.preview')}>
            <span>{t('profile.signature.preview')}</span>
            <p>{t('profile.signature.previewReply')}</p>
            <p>{text.trim()}</p>
          </div>
        )}
        {serverError && (
          <span className="field-error" role="alert">
            {t(serverError)}
          </span>
        )}
        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <ButtonSpinner />}
            <span>{t('profile.signature.save')}</span>
          </button>
        </div>
      </form>
    </section>
  )
}
