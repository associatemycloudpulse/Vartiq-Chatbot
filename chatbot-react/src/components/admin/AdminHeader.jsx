// Admin top bar: breadcrumb (workspace / current page), the Live pill, the notification bell (components/admin/NotificationBell.jsx:
// a pop-up with the newest notifications) and the profile menu (components/admin/ProfileMenu.jsx: the Dark Mode switch).
// Styled by components/admin/adminHeader.css. Rendered by layouts/AdminLayout.jsx.
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { useLocation } from 'react-router-dom'
import { useConnection } from 'helpers/useConnection'
import { formatDate } from 'helpers/formatTime'
import { AGENT_ROLE, DEMO_ROLE, normalizeRole, urls } from 'routes/url'
import AvailabilitySwitch from './AvailabilitySwitch'
import NotificationBell from './NotificationBell'
import ProfileMenu from './ProfileMenu'
import './adminHeader.css'
import { cap } from 'helpers/classNames'


// Page title translation key per admin path (locales/en.json "admin.nav").
const TITLE_BY_PATH = {
  [urls.dashboard]: 'admin.nav.dashboard',
  [urls.inbox]: 'admin.nav.inbox',
  [urls.agentInbox]: 'admin.nav.inbox',
  [urls.contacts]: 'admin.nav.contacts',
  [urls.campaigns]: 'admin.nav.campaigns',
  [urls.demoRequests]: 'admin.nav.demoRequests',
  [urls.reports]: 'admin.nav.insights',
  [urls.helpCenterAdmin]: 'admin.nav.helpCenter',
  [urls.team]: 'admin.nav.team',
  [urls.activityLog]: 'admin.nav.activityLog',
  [urls.settings]: 'admin.nav.settings',
  [urls.profile]: 'admin.nav.profile',
  [urls.agentProfile]: 'admin.nav.profile',
}

/**
 * Resolves the translation key of the admin page title from the current pathname.
 */
const resolveTitle = (pathname) => {
  if (TITLE_BY_PATH[pathname]) return TITLE_BY_PATH[pathname]
  const match = Object.entries(TITLE_BY_PATH).find(([path]) => pathname.startsWith(path))
  return match?.[1] ?? 'roles.admin'
}

/**
 * Admin panel top bar. Reads the signed-in user and the inbox overview from Redux. Takes no props.
 * Used in: layouts/AdminLayout.jsx
 */
export default function AdminHeader() {
  const { t } = useTranslation()
  const user = useSelector((store) => store.auth.user)
  const { pathname } = useLocation()
  const role = normalizeRole(user?.role) || 'user'
  // Live while the socket is up; "Connecting…", "Reconnecting…" or "Offline" otherwise (a demo account opens no socket and keeps "Live").
  const connection = useConnection('agent')
  const liveState = { connecting: 'connecting', reconnecting: 'reconnecting', offline: 'offline' }[connection] ?? 'live'
  return (
    <header className="topbar">
      <nav className="topbarCrumbs" aria-label={t('admin.breadcrumb')}>
        <span className="topbarChip">{user?.workspace ?? t('admin.workspace')}</span>
        <span aria-hidden="true">/</span>
        <h1>{t(resolveTitle(pathname))}</h1>
      </nav>

      <div className="topbarActions">
        {role === DEMO_ROLE && user?.demoExpiresAt && (
          <span className="badge badgeAmber">{t('admin.demoUntil', { date: formatDate(user.demoExpiresAt) })}</span>
        )}
        {role === AGENT_ROLE && <AvailabilitySwitch />}
        <span className={`topbarLive is${cap(liveState)}`} role="status">
          <span aria-hidden="true" /> {t(`admin.${liveState}`)}
        </span>
        <NotificationBell />
        <ProfileMenu />
      </div>
    </header>
  )
}
