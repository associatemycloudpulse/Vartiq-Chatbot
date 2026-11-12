// PasswordInput: password field with an eye button to show/hide the typed password.
// Styled by global `.input-group` / `.input` / `.icon-btn` classes in `assets/css/style.css` (no own CSS file).
// Rendered by `pages/auth/signIn/LoginForm.jsx`, `pages/auth/forgotPassword/ForgotPassword.jsx`, `pages/admin/profile/PasswordSection.jsx` and `pages/admin/team/AgentFormModal.jsx`.
import { useState } from 'react'
import { LockKeyhole, LockKeyholeOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * Password input with visibility toggle. Props: `hasError` – adds the red error style; all other props
 * (value, onChange, autoComplete, etc.) are passed straight to the `<input>`.
 * Used in: `pages/auth/signIn/LoginForm.jsx`, `pages/auth/forgotPassword/ForgotPassword.jsx`
 */
export default function PasswordInput({ hasError, ...props }) {
  const { t } = useTranslation()
  // Whether the password is shown as plain text.
  const [visible, setVisible] = useState(false)

  // Eye button flips `visible`, which switches the input type between 'password' and 'text'.
  return (
    <div className="input-group">
      <input {...props} type={visible ? 'text' : 'password'} className={hasError ? 'input has-error' : 'input'} />
      <button
        type="button"
        className="icon-btn"
        aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <LockKeyholeOpen size={16} /> : <LockKeyhole size={16} />}
      </button>
    </div>
  )
}
