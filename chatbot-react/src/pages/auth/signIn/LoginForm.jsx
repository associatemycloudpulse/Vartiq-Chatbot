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
import { LoginError, login } from './loginApi'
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
 * Email and password sign-in for `role`. Props: `role` ('admin' | 'agent'), `onSignedIn(user)` (the account was let in),
 * `onBusyChange(busy)` (lets the page lock the role toggle while
 * a request runs).
 * Used in: pages/auth/signIn/SignIn.jsx.
 */
export default function LoginForm({ role, onSignedIn, onBusyChange }) {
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
  const cooldown = useLoginCooldown()
  const busy = submitting || cooldown.locked

  const setBusy = (value) => {
    setSubmitting(value)
    onBusyChange?.(value)
  }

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
    setBusy(true)
    try {
      const result = await login(role, email, password)
      cooldown.reset()
      saveRemembered(remember, email.trim())
      onSignedIn(result.user)
    } catch (err) {
      if (err instanceof LoginError && err.kind === 'credentials') cooldown.recordFailure()
      setFormError(err instanceof LoginError ? err.message : 'common.somethingWrong')
    } finally {
      setBusy(false)
    }
  }

  // While locked the alert says so once (the countdown is only on the button, so screen readers are not spammed).
  const alert = t(cooldown.locked ? 'auth.tooManyAttempts' : formError)

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <div className="form-field">
        <label className="form-label" htmlFor={emailId}>
          {t('common.email')}
        </label>
        <input
          id={emailId}
          type="email"
          name="email"
          autoComplete="email"
          className={errors.email ? 'input has-error' : 'input'}
          value={email}
          onChange={update('email', setEmail)}
          placeholder={ROLE_COPY[role].placeholder}
          aria-invalid={Boolean(errors.email)}
        />
        {errors.email && <span className="field-error">{t(errors.email)}</span>}
      </div>

      <div className="form-field">
        <div className="auth-row">
          <label className="form-label" htmlFor={passwordId}>
            {t('common.password')}
          </label>
          <Link to={urls.forgotPassword} state={{ portal: role }} className="link text-sm">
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
        {errors.password && <span className="field-error">{t(errors.password)}</span>}
      </div>

      <label className="checkbox signin-remember">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        {t('auth.rememberMe')}
      </label>

      <div className="signin-live" aria-live="polite">
        {alert && <p className="signin-alert">{alert}</p>}
      </div>

      <button type="submit" className="btn btn-lg btn-block signin-submit" disabled={busy}>
        {submitting && <ButtonSpinner />}
        <span>{cooldown.locked ? t('auth.tryAgainIn', { seconds: cooldown.secondsLeft }) : t('nav.signIn')}</span>
      </button>
    </form>
  )
}
