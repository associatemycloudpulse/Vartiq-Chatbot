// Sign-in page: Admin / Agent toggle and the email + password form.
// Styled by ./signIn.css (and layouts/authLayout.css for the page shell). Rendered at /dashboard (visitors), /admin/login and
// /agent/login inside AuthLayout (guest only). The dark panel on the right follows the chosen role through AuthLayout.
import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { ADMIN_ROLE, homeFor, urls } from 'routes/url'
import { sessionStarted } from 'store/slices/authSlice'
import { ROLE_COPY } from 'utils/constants/authContent'
import { successToast } from 'utils/toastMessage'
import LoginForm from './LoginForm'
import RoleToggle from './RoleToggle'
import './signIn.css'

/**
 * Sign-in for admins and agents. Props: `initialRole` ('admin' | 'agent'): which tab is open first (/agent/login opens
 * Agent). The server still decides the real role, so picking the wrong tab with a correct account is refused by login().
 * Used in: pages/auth/adminLogin/AdminLogin.jsx, pages/auth/agentLogin/AgentLogin.jsx and routes/index.jsx (the /dashboard sign-in).
 */
export default function SignIn({ initialRole = 'admin', onRoleChange }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const location = useLocation()
  // The role is published to AuthLayout through the outlet, or through `onRoleChange` when the layout wraps this page directly (/dashboard).
  const outletContext = useOutletContext()
  const publishRole = onRoleChange ?? outletContext?.setRole
  const [role, setRole] = useState(initialRole)
  const [busy, setBusy] = useState(false)

  // Tell AuthLayout which role is open so its right-hand panel shows that role's points.
  useEffect(() => {
    publishRole?.(role)
  }, [role, publishRole])

  /**
   * Starts the session in Redux and opens the page the person came from (admins) or their start page.
   * Used in: this file (LoginForm onSignedIn).
   */
  const finish = (user) => {
    dispatch(sessionStarted(user))
    successToast(t('auth.welcomeBack', { name: user.name.split(' ')[0] }))
    // Admins return to the dashboard page they were sent here from (else the dashboard); agents always open the inbox.
    const from = location.state?.from
    const openedApp = from === urls.dashboard || from?.startsWith(`${urls.admin}/`) || from === urls.admin
    navigate(user.role === ADMIN_ROLE && openedApp ? from : homeFor(user), { replace: true })
  }

  return (
    <div className="signin">
      <div className="signin-card">
        <>
            <RoleToggle role={role} onChange={setRole} disabled={busy} />
            {/* Both roles' headings sit in one grid cell (only the open one is visible), so the card keeps the
                height of the taller one and does not jump when the role is switched. */}
            <div className="signin-head">
              {Object.entries(ROLE_COPY).map(([key, { title, subtitle }]) => (
                <div key={key} className={`signin-head-role${key === role ? ' is-active' : ''}`}>
                  <h1>{t(title)}</h1>
                  <p className="signin-sub">{t(subtitle)}</p>
                  {key === 'admin' && (
                    <p className="signin-secure">
                      <Lock size={14} aria-hidden="true" /> {t('auth.secureAdmin')}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <LoginForm role={role} onSignedIn={finish} onBusyChange={setBusy} />
        </>
      </div>

      {/* A demo customer has their own sign-in page; this is a plain link to it, not a redirect. */}
      <p className="signin-sub">
        <Link to={urls.customerLogin} className="link">
          {t('auth.customerLink')}
        </Link>
      </p>
    </div>
  )
}
