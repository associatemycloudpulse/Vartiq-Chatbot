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
 * Layout route for auth pages. `<Outlet />` renders the child page (`pages/auth/signIn/SignIn.jsx`, the customer sign-in,
 * `pages/auth/forgotPassword/ForgotPassword.jsx` ...). Takes no props.
 * It keeps the open portal ('staff' or 'customer'; `setRole` is handed to the page through the outlet context) so the right-hand
 * panel shows that portal's points, and keeps it while the person visits Forgot password.
 * It can also be used directly (not as a layout route) with ordinary `children`: that is how /dashboard shows the staff
 * sign-in for a visitor who is not signed in.
 * Used in: `routes/index.jsx`
 */
export default function AuthLayout({ children }) {
  const location = useLocation()
  // 'staff' | 'customer'. Starts from the customer sign-in address, or the portal a link passed along (Forgot password's "back" link), else staff.
  const [role, setRole] = useState(location.pathname === urls.customerLogin || location.state?.portal === 'customer' ? 'customer' : 'staff')

  return (
    <div className="auth-layout">
      {/* Section: left column – logo, theme toggle, auth page (Outlet) and legal text */}
      <div className="auth-main">
        <div className="auth-top">
          {/* The customer pages take the logo back to the landing page. The staff sign-in is its own closed portal: its logo does nothing,
              so it never links out to the website or anywhere else. */}
          <Logo to={role === 'customer' ? urls.home : null} />
          <div className="auth-top-actions">
            <ThemeToggle />
          </div>
        </div>
        <div className="auth-form-wrap">
          {children ?? <Outlet context={{ role, setRole }} />}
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
