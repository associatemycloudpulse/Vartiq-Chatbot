// "Password" section of My profile: current, new and confirm password with show/hide buttons, and a live checklist of what a
// good new password needs. The server keeps this browser signed in (fresh session) and signs the account out on every other device.
// Styled by ./profile.css. Rendered by ./Profile.jsx.
import { useState } from 'react'
import { Check, Circle, KeyRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import PasswordInput from 'components/shared/Form/PasswordInput'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { changePassword } from 'store/thunks/authThunk'
import { PASSWORD_REGEX } from 'utils/constants/regexVariables'
import { validationMessage } from 'utils/constants/validationMessage'
import { successToast } from 'utils/toastMessage'
import ProfileSectionHead from './ProfileSectionHead'
import { cap } from 'helpers/classNames'


const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' }

// What a new password needs (the same rule as PASSWORD_REGEX, one line each); `label` is a translation key.
// Used in: this file (checklist and strength bar).
const RULES = [
  { id: 'length', label: 'profile.password.ruleLength', test: (value) => value.length >= 8 },
  { id: 'lower', label: 'profile.password.ruleLower', test: (value) => /[a-z]/.test(value) },
  { id: 'upper', label: 'profile.password.ruleUpper', test: (value) => /[A-Z]/.test(value) },
  { id: 'number', label: 'profile.password.ruleNumber', test: (value) => /\d/.test(value) },
  { id: 'special', label: 'profile.password.ruleSpecial', test: (value) => /[!@#$%^&*]/.test(value) },
]

/**
 * Change password section.
 * Used in: ./Profile.jsx.
 */
export default function PasswordSection() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  // Saves this section, one save at a time (`saving` drives the button spinner); a refusal shows under the form.
  const [save, saving] = useAsyncAction(
    async () => {
      await dispatch(changePassword(form)).unwrap()
      setForm(EMPTY)
      successToast(t('profile.passwordChanged'))
    },
    { onError: setServerError },
  )
  const passed = RULES.filter((rule) => rule.test(form.newPassword)).length
  // The confirm field is checked as it is typed (and when the new password changes): it must be exactly the same text.
  const confirmTyped = form.confirmPassword.length > 0
  const mismatch = confirmTyped && form.confirmPassword !== form.newPassword
  const matches = confirmTyped && !mismatch
  const strength = !form.newPassword ? 'none' : passed <= 2 ? 'weak' : passed < RULES.length ? 'fair' : 'strong'

  /**
   * Returns an onChange handler for one field: stores the value and clears that field's error.
   * Used in: this file (the three password inputs).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setServerError('')
  }

  /**
   * Validates the three fields, then saves -> POST profile/change-password. The form is cleared on success.
   * Used in: this file (form onSubmit).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (!form.currentPassword) nextErrors.currentPassword = validationMessage.enterPassword
    if (!form.newPassword) nextErrors.newPassword = validationMessage.enterNewPassword
    else if (!PASSWORD_REGEX.test(form.newPassword)) nextErrors.newPassword = validationMessage.validPassword
    else if (form.newPassword === form.currentPassword) nextErrors.newPassword = 'profile.samePassword'
    if (form.confirmPassword !== form.newPassword) nextErrors.confirmPassword = validationMessage.passwordMismatch
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    setServerError('')
    save()
  }

  return (
    <section className="profilePanel" aria-labelledby="profile-password-title">
      <ProfileSectionHead id="profile-password-title" icon={KeyRound} title={t('profile.changePassword')} intro={t('profile.password.intro')} />
      <form className="form profileForm" onSubmit={onSubmit} noValidate>
        <label className="formField">
          <span className="formLabel">{t('profile.currentPassword')}</span>
          <PasswordInput autoComplete="current-password" value={form.currentPassword} hasError={Boolean(errors.currentPassword)} onChange={update('currentPassword')} />
          {errors.currentPassword && <span className="fieldError">{t(errors.currentPassword)}</span>}
        </label>

        <div className="profileDivider" />

        <div className="formRow">
          <label className="formField">
            <span className="formLabel">{t('auth.reset.newPassword')}</span>
            <PasswordInput autoComplete="new-password" value={form.newPassword} hasError={Boolean(errors.newPassword)} onChange={update('newPassword')} />
            {errors.newPassword && <span className="fieldError">{t(errors.newPassword)}</span>}
          </label>
          <label className="formField">
            <span className="formLabel">{t('auth.reset.confirmPassword')}</span>
            <PasswordInput autoComplete="new-password" value={form.confirmPassword} hasError={Boolean(errors.confirmPassword) || mismatch} onChange={update('confirmPassword')} />
            {mismatch ? (
              <span className="fieldError" role="alert">
                {t(validationMessage.passwordMismatch)}
              </span>
            ) : matches ? (
              <span className="fieldOk">
                <Check size={14} aria-hidden="true" /> {t('profile.password.match')}
              </span>
            ) : (
              errors.confirmPassword && <span className="fieldError">{t(errors.confirmPassword)}</span>
            )}
          </label>
        </div>

        {/* Section: strength bar and the checklist, updating as the new password is typed */}
        <div className="pwRules">
          <div className={`pwMeter is${cap(strength)}`} role="status" aria-live="polite">
            <div className="pwMeterBar">
              <span style={{ width: `${(passed / RULES.length) * 100}%` }} />
            </div>
            <strong>{strength === 'none' ? t('profile.password.rulesTitle') : t(`profile.password.${strength}`)}</strong>
          </div>
          <ul>
            {RULES.map((rule) => {
              const ok = rule.test(form.newPassword)
              return (
                <li key={rule.id} className={ok ? 'isOk' : ''}>
                  {ok ? <Check size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                  {t(rule.label)}
                </li>
              )
            })}
          </ul>
        </div>

        {serverError && (
          <span className="fieldError" role="alert">
            {t(serverError)}
          </span>
        )}
        <div>
          <button type="submit" className="btn btnPrimary" disabled={saving || mismatch}>
            {saving && <ButtonSpinner />}
            <span>{t('profile.changePassword')}</span>
          </button>
        </div>
      </form>
    </section>
  )
}
