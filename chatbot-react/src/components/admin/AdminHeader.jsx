// Admin top bar: breadcrumb (workspace / current page), the Live pill, the notification-sound bell and the
// profile menu (components/admin/ProfileMenu.jsx: My profile, security, Help center, Dark Mode and Log out).
// Styled by components/admin/adminHeader.css. Rendered by layouts/AdminLayout.jsx.
import { Bell, BellOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { useLocation } from 'react-router-dom'
import { useAsyncAction } from 'helpers/asyncAction'
import { useConnection } from 'helpers/useConnection'
import { formatDate } from 'helpers/formatTime'
import { AGENT_ROLE, DEMO_ROLE, normalizeRole, urls } from 'routes/url'
import { updatePreferences } from 'store/thunks/authThunk'
import { successToast } from 'utils/toastMessage'
import AvailabilitySwitch from './AvailabilitySwitch'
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
  const dispatch = useDispatch()
  const user = useSelector((store) => store.auth.user)
  const { pathname } = useLocation()
  const role = normalizeRole(user?.role) || 'user'
  // Live while the socket is up; "Connecting…", "Reconnecting…" or "Offline" otherwise (a demo account opens no socket and keeps "Live").
  const connection = useConnection('agent')
  const liveState = { connecting: 'connecting', reconnecting: 'reconnecting', offline: 'offline' }[connection] ?? 'live'
  // Whether the sound for new customer messages is on (the same switch as Profile → Notifications; on unless the user turned it off).
  const soundOn = user?.notificationSound?.enabled ?? true

  // Turns the sound on or off and saves it with the user's other saved preferences (PUT profile/preferences), one save at a time.
  // The bell goes nowhere: it only flips the sound.
  const [toggleSound, saving] = useAsyncAction(async () => {
    await dispatch(
      updatePreferences({
        messageSignature: user?.messageSignature ?? '',
        signatureEnabled: Boolean(user?.signatureEnabled),
        notificationSound: { tone: 'ding', when: 'mine-and-unassigned', ...user?.notificationSound, enabled: !soundOn },
      }),
    ).unwrap()
    successToast(t(soundOn ? 'admin.soundOff' : 'admin.soundOn'))
  })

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
        <button
          type="button"
          className={soundOn ? 'topbarBell' : 'topbarBell isMuted'}
          aria-label={t('admin.notificationSound')}
          aria-pressed={soundOn}
          title={t(soundOn ? 'admin.soundIsOn' : 'admin.soundIsOff')}
          disabled={saving}
          onClick={() => toggleSound()}
        >
          {soundOn ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}
        </button>
        <ProfileMenu />
      </div>
    </header>
  )
}
