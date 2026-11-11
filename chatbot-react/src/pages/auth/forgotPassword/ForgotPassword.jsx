// Forgot password page: 3 steps – email -> 6-digit code emailed by the server -> new password.
// Styled by layouts/authLayout.css (auth-card, auth-steps, auth-note) and global form/otp styles.
// Rendered by routes/index.jsx at urls.forgotPassword ('/forgot-password') inside AuthLayout (guest only).
import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import OtpInput from 'components/shared/Form/OtpInput'
import PasswordInput from 'components/shared/Form/PasswordInput'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { urls } from 'routes/url'
import { forgotPassword, resetPassword, verifyResetCode } from 'store/thunks/authThunk'
import { EMAIL_REGEX, PASSWORD_REGEX, RESET_CODE_REGEX } from 'utils/constants/regexVariables'
import { validationMessage } from 'utils/constants/validationMessage'
import { errorToast, successToast } from 'utils/toastMessage'

// Step order for the progress bar. Used in: this file (auth-steps and step switching).
const STEPS = ['email', 'code', 'password']

/**
 * Formats seconds as m:ss for the resend countdown, e.g. 45 -> "0:45".
 * Used in: this file ("Resend code" button).
 */
const formatCountdown = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/**
 * Forgot password flow. Calls forgotPassword (send code), verifyResetCode (check code) and resetPassword
 * (save new password) from store/thunks/authThunk.js, then sends the user to sign in.
 * Used in: routes/index.jsx (lazy-loaded route for urls.forgotPassword)
 */
export default function ForgotPassword() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const location = useLocation()
  const signInUrl = { admin: urls.adminLogin, agent: urls.agentLogin, customer: urls.customerLogin }[location.state?.portal] ?? urls.loginOptions
  // true while an auth thunk is running; disables the buttons and shows the spinner
  const loading = useSelector((store) => store.auth.status === 'loading')
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState({})
  // Seconds until "Resend code" is allowed again, and how long the code stays valid (both sent by the server).
  const [resendIn, setResendIn] = useState(0)
  const [expiresMinutes, setExpiresMinutes] = useState(10)

  // Counts the resend timer down once per second while it is above zero.
  useEffect(() => {
    if (resendIn <= 0) return undefined
    const timer = setTimeout(() => setResendIn((seconds) => seconds - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  /**
   * Asks the server to email a code to `email` and starts the resend countdown.
   * Used in: this file (submitEmail and "Resend code" button).
   */
  const sendCode = async () => {
    const result = await dispatch(forgotPassword({ email: email.trim() })).unwrap()
    setResendIn(result?.resendSeconds ?? 60)
    setExpiresMinutes(result?.expiresMinutes ?? 10)
  }

  /**
   * Step 1: validates the email, sends the code and moves to the code step.
   * Used in: this file (email form onSubmit).
   */
  const submitEmail = async (event) => {
    event.preventDefault()
    if (!email.trim()) return setErrors({ email: validationMessage.enterEmail })
    if (!EMAIL_REGEX.test(email.trim())) return setErrors({ email: validationMessage.validEmail })
    try {
      await sendCode()
      setCode('')
      setErrors({})
      setStep('code')
    } catch (message) {
      errorToast(message)
    }
  }

  /**
   * Sends a fresh code after the countdown ends; the previous code stops working.
   * Used in: this file ("Resend code" button).
   */
  const resendCode = async () => {
    try {
      await sendCode()
      setCode('')
      setErrors({})
      successToast(t('auth.reset.resent'))
    } catch (message) {
      errorToast(message)
    }
  }

  /**
   * Step 2: checks the 6-digit code with the server, then moves to the new-password step.
   * Runs on submit and automatically once all 6 digits are filled in.
   * Used in: this file (code form onSubmit and handleCodeChange).
   */
  const submitCode = async (event, value = code) => {
    event?.preventDefault()
    if (loading) return
    if (!RESET_CODE_REGEX.test(value)) return setErrors({ code: validationMessage.enterCode })
    try {
      await dispatch(verifyResetCode({ email: email.trim(), code: value })).unwrap()
      setErrors({})
      setStep('password')
    } catch (message) {
      setErrors({ code: message })
      setCode('')
    }
  }

  /**
   * Updates the code and verifies it as soon as the last digit is entered.
   * Used in: this file (OtpInput onChange).
   */
  const handleCodeChange = (value) => {
    setCode(value)
    setErrors({})
    if (value.length === 6) submitCode(null, value)
  }

  /**
   * Step 3: validates the new password + confirmation and saves it, then goes to sign in.
   * Used in: this file (new password form onSubmit).
   */
  const submitPassword = async (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (!password) nextErrors.password = validationMessage.enterNewPassword
    else if (!PASSWORD_REGEX.test(password)) nextErrors.password = validationMessage.validPassword
    if (confirm !== password) nextErrors.confirm = validationMessage.passwordMismatch
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    try {
      await dispatch(resetPassword({ email: email.trim(), code, password })).unwrap()
      successToast(t('auth.reset.changed'))
      navigate(signInUrl, { replace: true })
    } catch (message) {
      errorToast(message)
      setCode('')
      setStep('code')
    }
  }

  /**
   * Goes back to the email step to fix a typo in the address.
   * Used in: this file ("Change email" button).
   */
  const changeEmail = () => {
    setStep('email')
    setCode('')
    setErrors({})
  }

  const stepIndex = STEPS.indexOf(step)

  return (
    <div className="auth-card">
      <Link to={signInUrl} className="btn btn-ghost btn-sm auth-back">
        <ArrowLeft size={16} /> {t('auth.reset.backToLogin')}
      </Link>

      {/* Section: 3-step progress bar */}
      <ol className="auth-steps" aria-label={t('auth.reset.stepOf', { step: stepIndex + 1, total: STEPS.length })}>
        {STEPS.map((name, index) => (
          <li key={name} className={index <= stepIndex ? 'is-done' : ''} />
        ))}
      </ol>

      {/* Heading and subtitle of each step: auth.reset.<step>Title / <step>Subtitle in locales/en.json */}
      <h1>{t(`auth.reset.${step}Title`)}</h1>
      {step === 'code' ? (
        <p>
          <Trans
            i18nKey="auth.reset.codeSubtitle"
            values={{ email: email.trim(), minutes: expiresMinutes }}
            components={{ b: <b /> }}
          />
        </p>
      ) : (
        <p>{t(`auth.reset.${step}Subtitle`)}</p>
      )}

      {/* Section: step 1 – email */}
      {step === 'email' && (
        <form className="form" onSubmit={submitEmail} noValidate>
          <label className="form-field">
            <span className="form-label">{t('common.email')}</span>
            <input
              type="email"
              autoComplete="email"
              className={errors.email ? 'input has-error' : 'input'}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setErrors({})
              }}
              placeholder="example@gmail.com"
              autoFocus
            />
            {errors.email && <span className="field-error">{t(errors.email)}</span>}
          </label>
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
            {loading && <ButtonSpinner />}
            <span>{t('auth.reset.sendCode')}</span>
          </button>
        </form>
      )}

      {/* Section: step 2 – 6-digit code */}
      {step === 'code' && (
        <form className="form" onSubmit={submitCode} noValidate>
          <div className="form-field">
            <span className="form-label">{t('auth.reset.codeLabel')}</span>
            <OtpInput value={code} onChange={handleCodeChange} hasError={Boolean(errors.code)} disabled={loading} autoFocus />
            {errors.code && <span className="field-error">{t(errors.code)}</span>}
          </div>
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
            {loading && <ButtonSpinner />}
            <span>{t('auth.reset.verifyCode')}</span>
          </button>
          <div className="auth-note">
            <button type="button" className="btn btn-ghost btn-sm" onClick={resendCode} disabled={loading || resendIn > 0}>
              {resendIn > 0 ? t('auth.reset.resendIn', { time: formatCountdown(resendIn) }) : t('auth.reset.resend')}
            </button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm auth-change" onClick={changeEmail}>
            {t('auth.reset.changeEmail')}
          </button>
        </form>
      )}

      {/* Section: step 3 – new password */}
      {step === 'password' && (
        <form className="form" onSubmit={submitPassword} noValidate>
          <label className="form-field">
            <span className="form-label">{t('auth.reset.newPassword')}</span>
            <PasswordInput
              autoComplete="new-password"
              value={password}
              hasError={Boolean(errors.password)}
              onChange={(event) => {
                setPassword(event.target.value)
                setErrors({})
              }}
              placeholder={t('auth.reset.newPasswordPlaceholder')}
              autoFocus
            />
            {errors.password && <span className="field-error">{t(errors.password)}</span>}
          </label>
          <label className="form-field">
            <span className="form-label">{t('auth.reset.confirmPassword')}</span>
            <PasswordInput
              autoComplete="new-password"
              value={confirm}
              hasError={Boolean(errors.confirm)}
              onChange={(event) => {
                setConfirm(event.target.value)
                setErrors({})
              }}
              placeholder={t('auth.reset.confirmPlaceholder')}
            />
            {errors.confirm && <span className="field-error">{t(errors.confirm)}</span>}
          </label>
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
            {loading && <ButtonSpinner />}
            <span>{t('auth.reset.savePassword')}</span>
          </button>
        </form>
      )}
    </div>
  )
}
