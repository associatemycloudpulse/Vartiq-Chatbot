// Staff sign-in page: one heading and the email + password form, the same for admins and agents. The server decides the role; this
// page only opens the start page of the role the server returned.
// Styled by ./signIn.css (and layouts/authLayout.css for the page shell). Rendered at /dashboard (visitors) and /dashboard/login
// inside AuthLayout (guest only).
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { useLocation, useNavigate } from 'react-router-dom'
import { ADMIN_ROLE, homeFor, normalizeRole, urls } from 'routes/url'
import { sessionStarted } from 'store/slices/authSlice'
import { ROLE_COPY } from 'utils/constants/authContent'
import { successToast } from 'utils/toastMessage'
import LoginForm from './LoginForm'
import './signIn.css'

/**
 * Sign-in for admins and agents. Takes no props. A customer (demo) account is refused by login() and uses /customer/login.
 * Used in: routes/index.jsx (the /dashboard sign-in and /dashboard/login).
 */
export default function SignIn() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const location = useLocation()
  /**
   * Starts the session in Redux and opens the page the person came from (admins) or their start page.
   * Used in: this file (LoginForm onSignedIn).
   */
  const finish = (user) => {
    dispatch(sessionStarted(user))
    successToast(t('auth.welcomeBack', { name: user.name.split(' ')[0] }))
    // Admins return to the dashboard page they were sent here from (else the dashboard); agents always open the inbox.
    // Only an internal admin path is followed: anything else in the saved state is ignored.
    const from = location.state?.from
    const openedApp = from === urls.dashboard || from?.startsWith(`${urls.admin}/`) || from === urls.admin
    navigate(normalizeRole(user.role) === ADMIN_ROLE && openedApp ? from : homeFor(user), { replace: true })
  }

  return (
    <div className="signin">
      <div className="signin-card">
        <div className="signin-head signin-head-center">
          <h1>{t(ROLE_COPY.staff.title)}</h1>
        </div>
        <LoginForm role="staff" onSignedIn={finish} />
      </div>
    </div>
  )
}
