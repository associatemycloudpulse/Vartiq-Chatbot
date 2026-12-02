// ChannelCard: one verification channel (email or mobile) as a card with its own "Send / Resend code" button and countdown, code box and
// errors, so the two channels never wait for each other. It does not talk to the server itself: the page passes `onSend` and `onConfirm`.
// Styled by ./verification.css (.verify-*). Used by pages/admin/profile/VerificationSection.jsx and pages/auth/acceptInvitation/AcceptInvitation.jsx.
import { useEffect, useState } from 'react'
import { BadgeCheck, Mail } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { successToast, warningToast } from 'utils/toastMessage'
import './verification.css'


export const CODE_LENGTH = 6

// The two channels: id sent to the server, icon, and the translation keys of the title and of the "nothing to verify" note.
// Used in: this file (ChannelCard) and the two pages above.
export const CHANNELS = [
  { id: 'email', icon: Mail, title: 'profile.verify.email', unavailable: 'profile.verify.noEmail' },
]

/**
 * Props: `channel` (one of CHANNELS); `info` – the server's state for it ({ target (masked), verified, available, resendInSeconds,
 * expiresInSeconds }); `smsCountry`; `onSend()` – asks the server for a code and resolves { resendInSeconds, expiresInSeconds };
 * `onConfirm(code)` – checks the code and resolves when it is right; `onVerified()` – runs after that.
 * Used in: the two pages named above.
 */
export default function ChannelCard({ channel, info, smsCountry, onSend, onConfirm, onVerified }) {
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  // Seconds left before a new code may be asked for / before the current one expires; counted down here once a second.
  const [resend, setResend] = useState(info.resendInSeconds)
  const [expires, setExpires] = useState(info.expiresInSeconds)
  const Icon = channel.icon

  useEffect(() => {
    if (resend <= 0 && expires <= 0) return undefined
    const timer = setInterval(() => {
      setResend((seconds) => Math.max(0, seconds - 1))
      setExpires((seconds) => Math.max(0, seconds - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [resend > 0, expires > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  const [send, sending] = useAsyncAction(
    async () => {
      setError('')
      setCode('')
      const answer = await onSend()
      setResend(answer.resendInSeconds)
      setExpires(answer.expiresInSeconds)
      // No email / SMS service is set up on the server (development): nothing was sent, the code is in the server terminal.
      if (answer.delivered === false) warningToast(t('profile.verify.notDelivered', { channel: t(channel.title) }))
      else successToast(t('profile.verify.sent', { target: info.target }))
    },
    { onError: setError },
  )
  const [confirm, confirming] = useAsyncAction(
    async () => {
      setError('')
      await onConfirm(code)
      successToast(t('profile.verify.done'))
      onVerified()
    },
    { onError: setError },
  )

  const waiting = expires > 0
  const canSubmit = code.length === CODE_LENGTH && !confirming

  return (
    <section className="verifyCard" aria-labelledby={`verify-${channel.id}`}>
      <div className="verifyCardHead">
        <span className="verifyCardIcon" aria-hidden="true">
          <Icon size={18} />
        </span>
        <div>
          <h3 id={`verify-${channel.id}`}>{t(channel.title)}</h3>
          <p>{info.target || t(channel.unavailable)}</p>
        </div>
        {info.verified ? (
          <span className="badge badgeGreen verifyState">
            <BadgeCheck size={14} aria-hidden="true" /> {t('profile.verify.verified')}
          </span>
        ) : (
          <span className="badge verifyState">{t('profile.verify.notVerified')}</span>
        )}
      </div>

      {!info.verified && !info.available && info.target && <p className="verifyNote">{t('profile.verify.nationalOnly', { country: smsCountry })}</p>}

      {!info.verified && info.available && (
        <form
          className="verifyForm"
          onSubmit={(event) => {
            event.preventDefault()
            if (canSubmit) confirm()
          }}
          noValidate
        >
          {waiting && (
            <div className="verifyCode">
              <input
                className="input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={CODE_LENGTH}
                placeholder={'•'.repeat(CODE_LENGTH)}
                value={code}
                aria-label={t('profile.verify.codeLabel', { channel: t(channel.title) })}
                aria-invalid={Boolean(error)}
                disabled={confirming}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))
                  setError('')
                }}
              />
              <button type="submit" className="btn btnPrimary" disabled={!canSubmit}>
                {confirming && <ButtonSpinner />}
                <span>{t('profile.verify.confirm')}</span>
              </button>
            </div>
          )}
          {error && (
            <span className="fieldError" role="alert">
              {t(error)}
            </span>
          )}
          <div className="verifyActions">
            <button type="button" className="btn btnOutline btnSm" disabled={sending || resend > 0} onClick={() => send()}>
              {sending && <ButtonSpinner />}
              <span>{waiting ? t('profile.verify.resend') : t('profile.verify.send')}</span>
            </button>
            {resend > 0 && <span className="textSm muted">{t('profile.verify.resendIn', { seconds: resend })}</span>}
            {waiting && resend <= 0 && <span className="textSm muted">{t('profile.verify.expiresIn', { minutes: Math.max(1, Math.ceil(expires / 60)) })}</span>}
          </div>
        </form>
      )}
    </section>
  )
}
