// Accept-invitation page: the link in an agent's invitation email opens it. Step 1 and 2 – verify the email address and the mobile
// number, each with its own code (they do not depend on each other); step 3 – choose a password, which stays locked until both are
// verified. The server hashes the password and activates the account; the agent then signs in as usual.
// Styled by layouts/authLayout.css (auth-card) and components/shared/Verification/verification.css.
// Rendered by routes/index.jsx at urls.acceptInvitation ('/accept-invitation') inside AuthLayout (guest only).
import { useCallback, useEffect, useState } from 'react'
import { Check, Circle, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import PasswordInput from 'components/shared/Form/PasswordInput'
import Loader, { ButtonSpinner } from 'components/shared/Loader/Loader'
import ChannelCard, { CHANNELS } from 'components/shared/Verification/ChannelCard'
import { useAsyncAction } from 'helpers/asyncAction'
import { urls } from 'routes/url'
import { fetchInvitation, sendInvitationCode, setInvitationPassword, verifyInvitationCode } from 'store/thunks/invitationThunk'
import { PASSWORD_REGEX } from 'utils/constants/regexVariables'
import { validationMessage } from 'utils/constants/validationMessage'
import { successToast } from 'utils/toastMessage'
import './acceptInvitation.css'

// What a password needs (the same rule as PASSWORD_REGEX, one line each); `label` is a translation key (shared with My profile).
// Used in: this file (checklist).
const RULES = [
  { id: 'length', label: 'profile.password.ruleLength', test: (value) => value.length >= 8 },
  { id: 'lower', label: 'profile.password.ruleLower', test: (value) => /[a-z]/.test(value) },
  { id: 'upper', label: 'profile.password.ruleUpper', test: (value) => /[A-Z]/.test(value) },
  { id: 'number', label: 'profile.password.ruleNumber', test: (value) => /\d/.test(value) },
  { id: 'special', label: 'profile.password.ruleSpecial', test: (value) => /[!@#$%^&*]/.test(value) },
]

/**
 * The page. Calls the invitation thunks (store/thunks/invitationThunk.js) with the token from the link.
 * Used in: routes/index.jsx (lazy-loaded route for urls.acceptInvitation).
 */
export default function AcceptInvitation() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  // null while loading; 'invalid' when the link is unknown / expired / used; else the server's state.
  const [state, setState] = useState(null)
  const [form, setForm] = useState({ password: '', confirmPassword: '' })
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')

  /**
   * Loads the invitation state (also after a code was accepted, so the password step opens by itself).
   * Used in: this file (first load, onVerified).
   */
  const load = useCallback(
    () =>
      dispatch(fetchInvitation({ token }))
        .unwrap()
        .then(setState)
        .catch((error) => {
          if (error?.name !== 'AbortError') setState('invalid')
        }),
    [dispatch, token],
  )

  useEffect(() => {
    // No token in the link: nothing to load.
    if (!token) {
      setState('invalid')
      return
    }
    load()
  }, [token, load])

  const [save, saving] = useAsyncAction(
    async () => {
      await dispatch(setInvitationPassword({ token, ...form })).unwrap()
      successToast(t('auth.invitation.done'))
      navigate(urls.staffLogin, { replace: true })
    },
    { onError: setServerError },
  )

  if (!state) return <Loader label={t('common.loading')} />
  if (state === 'invalid') {
    return (
      <div className="auth-card">
        <h1>{t('auth.invitation.invalidTitle')}</h1>
        <p>{t('auth.invitation.invalidText')}</p>
        <Link to={urls.staffLogin} className="btn btn-outline btn-block">
          {t('auth.invitation.toSignIn')}
        </Link>
      </div>
    )
  }

  const ready = state.passwordReady
  const confirmTyped = form.confirmPassword.length > 0
  const mismatch = confirmTyped && form.confirmPassword !== form.password

  /**
   * Returns an onChange handler for one password field: stores the value and clears the errors.
   * Used in: this file (the two inputs).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setServerError('')
  }

  /**
   * Checks both fields with the server's rules, then saves.
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    if (!ready || saving) return
    const next = {}
    if (!form.password) next.password = validationMessage.enterNewPassword
    else if (!PASSWORD_REGEX.test(form.password)) next.password = validationMessage.validPassword
    if (form.confirmPassword !== form.password) next.confirmPassword = validationMessage.passwordMismatch
    setErrors(next)
    if (Object.keys(next).length) return
    setServerError('')
    save()
  }

  return (
    <div className="auth-card auth-card-wide">
      <h1>{t('auth.invitation.title', { name: state.name.split(' ')[0] })}</h1>
      <p>{t('auth.invitation.subtitle')}</p>

      {/* Section: step 1 and 2 – the two verifications, independent of each other */}
      <div className="verify-grid">
        {CHANNELS.map((channel) => (
          <ChannelCard
            key={`${channel.id}-${state.channels[channel.id].verified}`}
            channel={channel}
            info={state.channels[channel.id]}
            smsCountry={state.smsCountry}
            onSend={() => dispatch(sendInvitationCode({ token, channel: channel.id })).unwrap()}
            onConfirm={(code) => dispatch(verifyInvitationCode({ token, channel: channel.id, code })).unwrap()}
            onVerified={load}
          />
        ))}
      </div>

      {/* Section: step 3 – the password, locked until both are verified */}
      <form className="form invite-password" onSubmit={onSubmit} noValidate aria-disabled={!ready}>
        <h2>
          {!ready && <Lock size={16} aria-hidden="true" />} {t('auth.invitation.passwordTitle')}
        </h2>
        {!ready && <p className="text-sm muted">{t('auth.invitation.locked')}</p>}
        <fieldset className="invite-fieldset" disabled={!ready || saving}>
          <label className="form-field">
            <span className="form-label">{t('auth.reset.newPassword')}</span>
            <PasswordInput autoComplete="new-password" value={form.password} hasError={Boolean(errors.password)} onChange={update('password')} />
            {errors.password && <span className="field-error">{t(errors.password)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{t('auth.reset.confirmPassword')}</span>
            <PasswordInput autoComplete="new-password" value={form.confirmPassword} hasError={Boolean(errors.confirmPassword) || mismatch} onChange={update('confirmPassword')} />
            {mismatch ? (
              <span className="field-error" role="alert">
                {t(validationMessage.passwordMismatch)}
              </span>
            ) : confirmTyped ? (
              <span className="field-ok">
                <Check size={14} aria-hidden="true" /> {t('profile.password.match')}
              </span>
            ) : (
              errors.confirmPassword && <span className="field-error">{t(errors.confirmPassword)}</span>
            )}
          </label>
          <ul className="invite-rules">
            {RULES.map((rule) => {
              const ok = rule.test(form.password)
              return (
                <li key={rule.id} className={ok ? 'is-ok' : ''}>
                  {ok ? <Check size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                  {t(rule.label)}
                </li>
              )
            })}
          </ul>
          {serverError && (
            <span className="field-error" role="alert">
              {serverError}
            </span>
          )}
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!ready || saving}>
            {saving && <ButtonSpinner />}
            <span>{t('auth.invitation.save')}</span>
          </button>
        </fieldset>
      </form>
    </div>
  )
}
