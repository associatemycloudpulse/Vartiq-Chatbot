// AuthLayout: two-column page shell for sign-in / forgot-password – form on the left, ShowcasePanel on the right.
// Styled by `layouts/authLayout.css`. Rendered by `routes/index.jsx` (AUTH ROUTES, wrapped in GuestRoute, and the /dashboard sign-in).
import { useState } from 'react'
import { Trans } from 'react-i18next'
import { Link, Outlet, useLocation } from 'react-router-dom'
import Logo from 'components/shared/Logo/Logo'
import { urls } from 'routes/url'
import ThemeToggle from 'components/shared/ThemeToggle/ThemeToggle'
import ShowcasePanel from './ShowcasePanel'
import './authLayout.css'

/**
 * Layout route for auth pages. `<Outlet />` renders the child page (`pages/auth/adminLogin/AdminLogin.jsx`,
 * `pages/auth/agentLogin/AgentLogin.jsx` or `pages/auth/forgotPassword/ForgotPassword.jsx`). Takes no props.
 * It keeps the open sign-in role (`setRole` is handed to the page through the outlet context) so the right-hand
 * panel shows that role's points, and keeps it while the person visits Forgot password.
 * It can also be used directly (not as a layout route) with a function as `children`, called with `setRole`: that is how
 * /dashboard shows the sign-in for a visitor who is not signed in.
 * Used in: `routes/index.jsx`
 */
export default function AuthLayout({ children }) {
  const location = useLocation()
  // 'admin' | 'agent' | 'customer'. Starts from the portal a link passed along (Forgot password's "back" link), else admin.
  const [role, setRole] = useState(['agent', 'customer'].includes(location.state?.portal) ? location.state.portal : 'admin')

  return (
    <div className="auth-layout">
      {/* Section: left column – logo, theme toggle, auth page (Outlet) and legal text */}
      <div className="auth-main">
        <div className="auth-top">
          {/* The brand stays inside the dashboard portal: it never links out to the public website. */}
          <Logo to={urls.dashboard} />
          <div className="auth-top-actions">
            <ThemeToggle />
          </div>
        </div>
        <div className="auth-form-wrap">
          {typeof children === 'function' ? children(setRole) : <Outlet context={{ role, setRole }} />}
        </div>
        <p className="auth-legal">
          <Trans
            i18nKey="auth.legal"
            components={{ terms: <Link to="/terms-of-service" />, privacy: <Link to="/privacy-policy" /> }}
          />
        </p>
      </div>

      {/* Section: right column – decorative chat preview and points */}
      <ShowcasePanel role={role} />
    </div>
  )
}
