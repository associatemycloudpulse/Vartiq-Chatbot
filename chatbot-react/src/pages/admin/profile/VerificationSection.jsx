// "Verification" section of My profile: prove the email address and the mobile number with a one-time code. Each channel is its own
// card (components/shared/Verification/ChannelCard.jsx) with its own code, resend countdown and errors, so a slow SMS never blocks the
// email code (and the other way round).
// Rendered by ./Profile.jsx.
import { useEffect, useState } from 'react'
import { BadgeCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Loader from 'components/shared/Loader/Loader'
import ChannelCard, { CHANNELS } from 'components/shared/Verification/ChannelCard'
import { confirmVerificationCode, fetchVerification, sendVerificationCode } from 'store/thunks/authThunk'
import ProfileSectionHead from './ProfileSectionHead'

/**
 * The section: loads each channel's state and shows the two cards.
 * Used in: ./Profile.jsx.
 */
export default function VerificationSection() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const [state, setState] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = dispatch(fetchVerification())
    request
      .unwrap()
      .then((data) => {
        setFailed(false)
        setState(data)
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') setFailed(true)
      })
    return () => request.abort()
  }, [dispatch, attempt])

  return (
    <section className="profile-panel" aria-labelledby="profile-verify-title">
      <ProfileSectionHead id="profile-verify-title" icon={BadgeCheck} title={t('profile.verify.title')} intro={t('profile.verify.intro')} />
      {failed ? (
        <div className="empty-state" role="alert">
          <strong>{t('profile.verify.loadFailed')}</strong>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setAttempt((count) => count + 1)}>
            {t('common.tryAgain')}
          </button>
        </div>
      ) : !state ? (
        <Loader label={t('common.loading')} />
      ) : (
        <div className="verify-grid">
          {CHANNELS.map((channel) => (
            // Keyed on the state, so a card starts again from the server's numbers after a verification refreshes them.
            <ChannelCard
              key={`${channel.id}-${state.channels[channel.id].verified}-${state.channels[channel.id].target}`}
              channel={channel}
              info={state.channels[channel.id]}
              smsCountry={state.smsCountry}
              onSend={() => dispatch(sendVerificationCode({ channel: channel.id })).unwrap()}
              onConfirm={(code) => dispatch(confirmVerificationCode({ channel: channel.id, code })).unwrap()}
              onVerified={() => setAttempt((count) => count + 1)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
