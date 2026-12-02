// LoginForm: email + password form of the sign-in card (show/hide password, remember me, lock after repeated wrong
// passwords). The fields are checked here first (helpers/formValidation.js): an empty or malformed field shows its message
// under the input and no request is sent. The server's own message is still shown in the alert under the form.
// Styled by ./signIn.css and the shared .form / .input classes. Rendered by pages/auth/signIn/SignIn.jsx.
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import PasswordInput from 'components/shared/Form/PasswordInput'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { validateLogin } from 'helpers/formValidation'
import { urls } from 'routes/url'
import { ROLE_COPY } from 'utils/constants/authContent'
import { LoginError, login, resendMfa, verifyMfa } from './loginApi'
import useLoginCooldown from './useLoginCooldown'

// localStorage key of the email kept by "Remember me". Used in: this file (readRemembered, saveRemembered).
const REMEMBER_KEY = 'vartiq:remembered-email'

/**
 * Email saved by an earlier "Remember me", or '' (nothing saved, or storage blocked).
 * Used in: this file (LoginForm initial state).
 */
const readRemembered = () => {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * Stores the email when "Remember me" is ticked and forgets it when it is not. Only the email is kept, never the password.
 * Used in: this file (after a successful sign-in).
 */
const saveRemembered = (remember, email) => {
  try {
    if (remember) localStorage.setItem(REMEMBER_KEY, email)
    else localStorage.removeItem(REMEMBER_KEY)
  } catch {
    // Storage blocked: the email is simply not remembered.
  }
}

/**
 * Email and password sign-in. Props: `role` ('staff' | 'customer': which door and which page copy), `onSignedIn(user)` (the account was let in).
 * Used in: pages/auth/signIn/SignIn.jsx.
 */
export default function LoginForm({ role, onSignedIn }) {
  const { t } = useTranslation()
  const ids = useId()
  const emailId = `${ids}-email`
  const passwordId = `${ids}-password`
  const [email, setEmail] = useState(readRemembered)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(() => Boolean(readRemembered()))
  // The message for the last attempt: a translation key or the server's text (a rejected field, a server problem).
  const [formError, setFormError] = useState('')
  // Translation key of the problem under each field ({ email?, password? }), set when a submit is blocked.
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  // Second step (two-step sign-in): the answer of the first step ({ mfaToken, email, ... }) and the typed code.
  const [mfa, setMfa] = useState(null)
  const [code, setCode] = useState('')
  const cooldown = useLoginCooldown()
  const busy = submitting || cooldown.locked

  const update = (field, setter) => (event) => {
    setter(event.target.value)
    setFormError('')
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    if (busy) return
    setFormError('')
    const nextErrors = validateLogin({ email, password })
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    setSubmitting(true)
    try {
      const result = await login(role, email, password)
      cooldown.reset()
      saveRemembered(remember, email.trim())
      if (result.mfa) setMfa(result.mfa)
      else onSignedIn(result.user)
    } catch (err) {
      if (err instanceof LoginError && err.kind === 'credentials') cooldown.recordFailure()
      setFormError(err instanceof LoginError ? err.message : 'common.somethingWrong')
    } finally {
      setSubmitting(false)
    }
  }

  const onVerify = async (event) => {
    event.preventDefault()
    if (submitting) return
    setFormError('')
    if (!/^d{6}$/.test(code.trim())) return setFormError('auth.mfa.codeInvalid')
    setSubmitting(true)
    try {
      const result = await verifyMfa(role, mfa.mfaToken, code)
      onSignedIn(result.user)
    } catch (err) {
      setFormError(err instanceof LoginError ? err.message : 'common.somethingWrong')
    } finally {
      setSubmitting(false)
    }
  }

  const onResend = async () => {
    setFormError('')
    try {
      setMfa({ ...mfa, ...(await resendMfa(mfa.mfaToken)) })
      setCode('')
    } catch (err) {
      setFormError(err instanceof LoginError ? err.message : 'common.somethingWrong')
    }
  }

  // The second step replaces the form: a code sent to the (masked) email.
  if (mfa) {
    return (
      <form className="form" onSubmit={onVerify} noValidate>
        <p className="textSm">{t('auth.mfa.intro', { email: mfa.email, minutes: mfa.expiresMinutes })}</p>
        <div className="formField">
          <label className="formLabel" htmlFor={`${ids}-code`}>
            {t('auth.mfa.codeLabel')}
          </label>
          <input
            id={`${ids}-code`}
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => {
              setCode(event.target.value.replace(/D/g, ''))
              setFormError('')
            }}
            placeholder="123456"
            autoFocus
          />
        </div>
        <div className="signinLive" aria-live="polite">
          {formError && <p className="signinAlert">{t(formError)}</p>}
        </div>
        <button type="submit" className="btn btnLg btnBlock signinSubmit" disabled={submitting}>
          {submitting && <ButtonSpinner />}
          <span>{t('auth.mfa.verify')}</span>
        </button>
        <p className="textSm">
          <button type="button" className="link" onClick={onResend}>
            {t('auth.mfa.resend')}
          </button>
          {' · '}
          <button type="button" className="link" onClick={() => { setMfa(null); setCode(''); setPassword(''); setFormError('') }}>
            {t('auth.mfa.back')}
          </button>
        </p>
      </form>
    )
  }

  // While locked the alert says so once (the countdown is only on the button, so screen readers are not spammed).
  const alert = t(cooldown.locked ? 'auth.tooManyAttempts' : formError)

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <div className="formField">
        <label className="formLabel" htmlFor={emailId}>
          {t('common.email')}
        </label>
        <input
          id={emailId}
          type="email"
          name="email"
          autoComplete="email"
          className={errors.email ? 'input hasError' : 'input'}
          value={email}
          onChange={update('email', setEmail)}
          placeholder={ROLE_COPY[role].placeholder}
          aria-invalid={Boolean(errors.email)}
        />
        {errors.email && <span className="fieldError">{t(errors.email)}</span>}
      </div>

      <div className="formField">
        <div className="authRow">
          <label className="formLabel" htmlFor={passwordId}>
            {t('common.password')}
          </label>
          <Link to={urls.forgotPassword} state={{ portal: role }} className="link textSm">
            {t('auth.forgotPassword')}
          </Link>
        </div>
        <PasswordInput
          id={passwordId}
          name="password"
          autoComplete="current-password"
          value={password}
          hasError={Boolean(errors.password)}
          onChange={update('password', setPassword)}
          placeholder={t('auth.passwordPlaceholder')}
        />
        {errors.password && <span className="fieldError">{t(errors.password)}</span>}
      </div>

      <label className="checkbox signinRemember">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        {t('auth.rememberMe')}
      </label>

      <div className="signinLive" aria-live="polite">
        {alert && <p className="signinAlert">{alert}</p>}
      </div>

      <button type="submit" className="btn btnLg btnBlock signinSubmit" disabled={busy}>
        {submitting && <ButtonSpinner />}
        <span>{cooldown.locked ? t('auth.tryAgainIn', { seconds: cooldown.secondsLeft }) : t('nav.signIn')}</span>
      </button>
    </form>
  )
}
