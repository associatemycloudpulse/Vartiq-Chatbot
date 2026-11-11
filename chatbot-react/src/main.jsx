// App entry point (loaded by index.html): starts UI interactions, listens for session expiry
// and mounts <App /> inside the Redux Provider and BrowserRouter. Not imported by any other file.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { BrowserRouter } from 'react-router-dom'
// Starts i18next (English / Hindi texts, saved language) before any component renders.
import 'locales/i18n'
import { initInteractions } from 'helpers/interactions'
import { registerServiceWorker } from 'helpers/serviceWorker'
import { loginFor } from 'routes/url'
import { getErrorMessage, isAbortError, rememberSessionExpired, SESSION_EXPIRED_EVENT } from 'services/errorHandler'
import { clearAuthToken, getAccessExpiresAt } from 'services/authToken'
import { cancelRenewal, scheduleRenewal } from 'services/tokenRefresh'
import { logout } from 'store/slices/authSlice'
import store from 'store/store'
import { errorToast } from 'utils/toastMessage'
import App from './App.jsx'
// Self-hosted variable fonts (latin and other scripts are separate files, fetched only when a character needs them).
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/inter-tight/wght.css'
import './index.css'

// Turn on global button ripple + scroll-reveal animations (helpers/interactions.js).
initInteractions()

// Makes the app installable and gives it an offline page (production builds only; stores no account data).
registerServiceWorker()

/**
 * Runs when services/errorHandler.js fires SESSION_EXPIRED_EVENT (API returned 401 for a logged-in request).
 * Clears the Redux session via the `logout` action and sends the user to the sign-in page.
 * Used in: this file (global window listener, registered once at startup).
 */
window.addEventListener(SESSION_EXPIRED_EVENT, () => {
  const { signedIn, user } = store.getState().auth
  if (!signedIn) return
  // Back to the sign-in of the role that expired: staff to the admin / agent page, a customer to /customer/login.
  const dest = loginFor(user?.role)
  clearAuthToken()
  cancelRenewal()
  store.dispatch(logout())
  // The page reloads below, so the notice is kept for App.jsx to show on the sign-in page.
  rememberSessionExpired()
  window.location.replace(dest)
})

/**
 * Last safety net: a promise that failed without anyone catching it (a request made outside the thunks, a bug in a handler)
 * becomes one error toast (the same message is never shown twice at once) instead of a silent failure. Cancelled requests
 * are not errors. The technical error stays in the console.
 * Used in: this file (global window listener, registered once at startup).
 */
window.addEventListener('unhandledrejection', (event) => {
  if (isAbortError(event.reason)) return
  console.error('Unhandled promise rejection:', event.reason)
  errorToast(getErrorMessage(event.reason))
})

// A page opened with a session already running: renew the short-lived access token in time (the time was saved at sign-in or the last renewal).
if (store.getState().auth.signedIn) scheduleRenewal(getAccessExpiresAt())

// Render the React tree into <div id="root"> from index.html.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </Provider>
  </StrictMode>,
)
