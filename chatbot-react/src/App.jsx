// Root app component: global toast container, scroll restoration, the browser-tab title and all routes.
// Imported by: main.jsx.
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { ToastContainer } from 'react-toastify'
import 'react-toastify/dist/ReactToastify.css'
import { useLocation } from 'react-router-dom'
import ErrorBoundary from 'components/shared/ErrorBoundary/ErrorBoundary'
import ScrollToTop from 'helpers/ScrollToTop'
import { takeSessionExpired } from 'services/errorHandler'
import { ChatbotRoutes } from 'routes/index'
import { isPanelPath, pageTitleKey } from 'routes/url'
import { selectUnreadCount } from 'store/slices/conversationSlice'
import { toastContainerProps, warningToast } from 'utils/toastMessage'
import './assets/css/style.css'
import './assets/css/media.css'

/**
 * Keeps the browser-tab title in step with the page and the language: "Inbox · Vartiq" (routes/url.js pageTitleKey),
 * the plain app title on the homepage and unknown pages, and "(3) " in front on admin pages while 3 conversations
 * have unread messages, so an agent working in another tab sees them. The only place that sets document.title.
 * Used in: this file (App).
 */
const useDocumentTitle = (pathname, t) => {
  const signedIn = useSelector((state) => state.auth.signedIn)
  const unread = useSelector(selectUnreadCount)
  const key = pageTitleKey(pathname)
  const title = key ? t('pageTitle.format', { page: t(key) }) : t('app.title')
  const prefix = signedIn && unread > 0 && isPanelPath(pathname) ? `(${unread}) ` : ''
  useEffect(() => {
    document.title = `${prefix}${title}`
  }, [prefix, title])
}

// True when the last session ended on its own. Read once when the app starts (the flag is removed as it is read), not in an
// effect: a development double-mount would find it already gone the second time. Used in: this file (App).
const sessionEnded = takeSessionExpired()

/**
 * Top-level component that renders the toast container, the ScrollToTop helper and the route tree.
 * Used in: main.jsx (rendered inside Provider + BrowserRouter).
 */
function App() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  useDocumentTitle(pathname, t)
  // After the session ended on its own (services/errorHandler.js), say so on the page the person lands on. Shown from a timer
  // that the cleanup cancels: a development double-mount of this effect (StrictMode) would otherwise fire it while the toast
  // container is being torn down, and the toast would be lost.
  useEffect(() => {
    if (!sessionEnded) return undefined
    const timer = setTimeout(() => warningToast('errors.sessionExpired'), 0)
    return () => clearTimeout(timer)
  }, [])
  return (
    <>
      {/* Shows toasts fired from utils/toastMessage.js anywhere in the app: top-right below the header, newest first, at most
          three at once (more wait their turn); the settings and each kind's duration live in utils/toastMessage.js */}
      <ToastContainer {...toastContainerProps} aria-label={t('app.notifications')} />
      {/* Scrolls to top / to #hash on every route change */}
      <ScrollToTop />
      {/* All public, auth and dashboard routes (routes/index.jsx); a crash in one page shows a recovery screen
          instead of a blank app, and clears when the user moves to another page */}
      <ErrorBoundary resetKey={pathname}>
        <ChatbotRoutes />
      </ErrorBoundary>
    </>
  )
}

export default App
