// CustomerLayout: the shell of the customer (approved demo) dashboard: its own sidebar, a top bar with the demo's end date and a note
// that everything is read-only sample data. It is separate from the admin / agent shell (AdminLayout) and shares none of its data
// or sockets. Styled by ./customerLayout.css (+ the shared admin shell tokens and sidebar styles).
// Rendered by routes/index.jsx for /customer/* (behind CustomerRoute).
import { Eye, LayoutDashboard, LogOut, ChartColumn, Inbox, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { Link, NavLink, Outlet } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { LogoMark } from 'components/shared/Logo/Logo'
import ThemeToggle from 'components/shared/ThemeToggle/ThemeToggle'
import { urls } from 'routes/url'
import 'components/sidebar/appSidebar.css'
import './shellTokens.css'
import './dashboardLayout.css'
import './customerLayout.css'

// The customer's menu: every page shows sample data only. Used in: this file.
const NAV = [
  { to: urls.customerDashboard, label: 'customer.nav.overview', icon: LayoutDashboard },
  { to: urls.customerInbox, label: 'customer.nav.inbox', icon: Inbox },
  { to: urls.customerInsights, label: 'customer.nav.insights', icon: ChartColumn },
  { to: urls.customerProfile, label: 'customer.nav.profile', icon: UserRound },
]

/**
 * Days left of the demo (rounded up), or null when the account has no end date.
 * Used in: this file (top bar).
 */
const daysLeft = (expiresAt) => (expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 86400000)) : null)

/**
 * The customer dashboard shell. Takes no props.
 * Used in: routes/index.jsx.
 */
export default function CustomerLayout() {
  const { t } = useTranslation()
  const user = useSelector((store) => store.auth.user)
  const left = daysLeft(user?.demoExpiresAt)

  return (
    <div className="dashboard admin-panel customer-shell">
      <aside className="app-sidebar">
        <Link to={urls.customerDashboard} className="app-sidebar-brand">
          <LogoMark size={32} />
          <div>
            <strong>Vartiq</strong>
            <span>{t('customer.role')}</span>
          </div>
        </Link>
        <nav className="app-sidebar-nav" aria-label={t('customer.role')}>
          <div className="app-sidebar-group">
            <p className="app-sidebar-group-label">
              <span>{t('customer.nav.group')}</span>
            </p>
            {NAV.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} title={t(label)} className={({ isActive }) => (isActive ? 'is-active' : '')}>
                <Icon size={18} aria-hidden="true" />
                <span className="app-sidebar-label">{t(label)}</span>
              </NavLink>
            ))}
          </div>
        </nav>
        <div className="app-sidebar-user">
          <Avatar name={user?.name ?? t('common.you')} src={user?.avatar} size="sm" />
          <div>
            <strong>{user?.name}</strong>
            <span>{t('customer.role')}</span>
          </div>
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="customer-topbar">
          <span className="customer-chip">
            <Eye size={14} aria-hidden="true" /> {t('customer.previewChip')}
          </span>
          {left !== null && <span className="customer-expiry">{t('customer.daysLeft', { count: left })}</span>}
          <div className="customer-topbar-actions">
            <ThemeToggle />
            <Link to={urls.logout} className="btn btn-outline btn-sm">
              <LogOut size={15} aria-hidden="true" /> {t('customer.signOut')}
            </Link>
          </div>
        </header>
        <p className="customer-banner" role="note">
          {t('customer.banner')}
        </p>
        <div className="admin-content">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
