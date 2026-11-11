// Route guards that check the signed-in user and role in Redux. Every check is an allow-list: a page opens only for the
// roles named here, so a missing or unknown role never gets in. The user saved in localStorage is only a hint: every guard
// waits until the server has confirmed it (GET /v1/auth/me, fetchSession) before it opens a page or chooses a start page,
// so typing an admin URL or editing localStorage cannot open or redirect anywhere.
// The API enforces the same roles (403), these guards keep users on pages they can actually use.
// Imported by: routes/index.jsx.
import { useEffect } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { Navigate, useLocation } from 'react-router-dom'
import LazyLoader from 'components/shared/Loader/LazyLoader'
import { fetchSession } from 'store/thunks/authThunk'
import { ADMIN_ROLE, DEMO_ROLE, STAFF_ROLES, homeFor, normalizeRole, urls } from './url'

/**
 * Admin / agent dashboard shell guard: staff only. A customer (approved demo account) who types a staff URL is sent to their own
 * customer dashboard, never to a sign-in page. A guest who opens /dashboard sees `guestPortal` (the Admin / Agent sign-in) right
 * there; a guest on any other dashboard page is sent to /dashboard (and comes back after signing in), so no page or data of the
 * dashboard renders for them. The API enforces the same on every request (401 / 403).
 * The saved user is checked with the server once per page load first; until then a loader is shown.
 * Any other role is signed out.
 * Props: `guestPortal`: what a guest sees at /dashboard.
 * Used in: routes/index.jsx (wraps AdminLayout for /dashboard and /admin/*).
 */
export const ProtectedRoute = ({ children, guestPortal }) => {
  const dispatch = useDispatch()
  const signedIn = useSelector((store) => store.auth.signedIn)
  const user = useSelector((store) => store.auth.user)
  const sessionChecked = useSelector((store) => store.auth.sessionChecked)
  const location = useLocation()

  useEffect(() => {
    if (signedIn && !sessionChecked) dispatch(fetchSession())
  }, [dispatch, signedIn, sessionChecked])

  if (!signedIn) {
    if (location.pathname.replace(/\/+$/, '') === urls.loginOptions) return guestPortal
    return <Navigate to={urls.loginOptions} replace state={{ from: location.pathname }} />
  }

  if (!sessionChecked) return <LazyLoader />

  if (!STAFF_ROLES.includes(normalizeRole(user?.role))) {
    return <Navigate to={homeFor(user)} replace />
  }

  return children
}

/**
 * /dashboard for a signed-in admin or agent: sends them on to their own start page (admin panel or agent inbox).
 * Must sit inside ProtectedRoute (role already server-checked).
 * Used in: routes/index.jsx (the /dashboard route).
 */
export const StartPage = () => {
  const user = useSelector((store) => store.auth.user)
  return <Navigate to={homeFor(user)} replace />
}

/**
 * Pages for admins and agents (the inbox). A demo account is sent to its start page: it has no customer data to show.
 * Must sit inside ProtectedRoute (role already server-checked; the API refuses a demo account with 403 as well).
 * Used in: routes/index.jsx (inbox).
 */
export const StaffOnly = ({ children }) => {
  const user = useSelector((store) => store.auth.user)
  if (!STAFF_ROLES.includes(normalizeRole(user?.role))) return <Navigate to={homeFor(user)} replace />
  return children
}

/**
 * Admin-only pages (everything in the dashboard except the inbox). Anyone else is sent to their start page, so an
 * agent who types an admin URL lands in the inbox. Must sit inside ProtectedRoute (role already server-checked).
 * Used in: routes/index.jsx (every admin page except the inbox).
 */
export const AdminOnly = ({ children }) => {
  const user = useSelector((store) => store.auth.user)
  if (normalizeRole(user?.role) !== ADMIN_ROLE) return <Navigate to={homeFor(user)} replace />
  return children
}

/**
 * Customer dashboard guard: approved demo accounts only. A visitor goes to the customer sign-in (/customer/login), an admin or agent
 * who types a customer URL is sent to their own start page; nobody is sent to another role's sign-in page.
 * The saved user is checked with the server once per page load first, as in ProtectedRoute.
 * Used in: routes/index.jsx (wraps CustomerLayout for /customer/*).
 */
export const CustomerRoute = ({ children }) => {
  const dispatch = useDispatch()
  const signedIn = useSelector((store) => store.auth.signedIn)
  const user = useSelector((store) => store.auth.user)
  const sessionChecked = useSelector((store) => store.auth.sessionChecked)

  useEffect(() => {
    if (signedIn && !sessionChecked) dispatch(fetchSession())
  }, [dispatch, signedIn, sessionChecked])

  if (!signedIn) return <Navigate to={urls.customerLogin} replace />
  if (!sessionChecked) return <LazyLoader />
  if (normalizeRole(user?.role) !== DEMO_ROLE) return <Navigate to={homeFor(user)} replace />
  return children
}

/**
 * Pages for visitors who are not signed in (admin / agent / customer login, forgot password). A signed-in session never stays
 * on them: it is sent to its own start page (admin → dashboard, agent → inbox), but only after the server has confirmed the
 * saved role (a loader shows meanwhile); if that check fails the saved session is dropped and the page opens as for any guest.
 * A sign-in that just happened is already confirmed. The public website is NOT behind this guard: it works the same
 * signed in or not, and never calls the session API.
 * Props: `onlyRole`: when given, only a session with that role is sent on; any other signed-in role still sees the page. The customer
 * sign-in uses it, so the public website's Sign in never throws an admin or agent into the dashboard (staff enter at /dashboard).
 * Used in: routes/index.jsx (auth routes).
 */
export const GuestRoute = ({ children, onlyRole }) => {
  const dispatch = useDispatch()
  const signedIn = useSelector((store) => store.auth.signedIn)
  const user = useSelector((store) => store.auth.user)
  const sessionChecked = useSelector((store) => store.auth.sessionChecked)

  useEffect(() => {
    if (signedIn && !sessionChecked) dispatch(fetchSession())
  }, [dispatch, signedIn, sessionChecked])

  if (signedIn && !sessionChecked) return <LazyLoader />
  if (signedIn && (!onlyRole || normalizeRole(user?.role) === onlyRole)) return <Navigate to={homeFor(user)} replace />

  return children
}
