// Logout page: signs the user out, then redirects to the sign in page. Shows only a full-page loader (no own CSS).
// Rendered by routes/index.jsx at urls.logout ('/logout'); linked from components/sidebar/AppSidebar.jsx.
import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import LazyLoader from 'components/shared/Loader/LazyLoader'
import { loginFor } from 'routes/url'
import { clearAuthToken } from 'services/authToken'
import { cancelRenewal } from 'services/tokenRefresh'
import { logout } from 'store/slices/authSlice'
import { logoutUser } from 'store/thunks/authThunk'
import { dismissToast } from 'utils/toastMessage'

/**
 * Logout page: runs the logout flow on mount and shows a loader meanwhile.
 * Used in: routes/index.jsx (lazy-loaded route for urls.logout)
 */
export default function Logout() {
  const dispatch = useDispatch()
  const navigate = useNavigate()

  // On mount: end the server session, clear local auth, then open the matching sign-in page.
  // `active` stops the redirect if the component unmounts before the request finishes.
  useEffect(() => {
    let active = true
    const role = dispatch((_, getState) => getState().auth.user?.role)
    const dest = loginFor(role)
    dispatch(logoutUser()).finally(() => {
      if (!active) return
      clearAuthToken()
      cancelRenewal()
      dispatch(logout())
      // Messages about the session that just ended no longer apply.
      dismissToast()
      navigate(dest, { replace: true })
    })
    return () => {
      active = false
    }
  }, [dispatch, navigate])

  return <LazyLoader />
}
