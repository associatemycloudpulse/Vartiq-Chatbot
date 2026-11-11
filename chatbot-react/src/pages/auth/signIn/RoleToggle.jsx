// RoleToggle: segmented Admin / Agent switch at the top of the sign-in card.
// Styled by ./signIn.css (.role-toggle). Rendered by pages/auth/signIn/SignIn.jsx.
import { useTranslation } from 'react-i18next'
import { SIGN_IN_ROLES } from 'utils/constants/authContent'

/**
 * Two radio buttons drawn as a segmented control, so arrow keys, Tab and screen readers work without extra code.
 * Props: `role` ('admin' | 'agent'), `onChange(role)`, `disabled` (while a sign-in is running).
 * Used in: pages/auth/signIn/SignIn.jsx.
 */
export default function RoleToggle({ role, onChange, disabled = false }) {
  const { t } = useTranslation()
  return (
    <div className="role-toggle" role="radiogroup" aria-label={t('auth.signInAs')}>
      {SIGN_IN_ROLES.map(({ id, label, icon: Icon }) => (
        <label key={id} className={role === id ? 'role-option is-active' : 'role-option'}>
          <input
            type="radio"
            name="sign-in-role"
            value={id}
            checked={role === id}
            disabled={disabled}
            onChange={() => onChange(id)}
          />
          <Icon size={16} aria-hidden="true" />
          {t(label)}
        </label>
      ))}
    </div>
  )
}
