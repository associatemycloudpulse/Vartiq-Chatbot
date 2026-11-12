// AppSidebar: admin panel left navigation — brand with the current role, grouped page links, and a card with the signed-in user.
// Sign out and the theme / language choices live in the top bar's profile menu (components/admin/ProfileMenu.jsx).
// Styled by components/sidebar/appSidebar.css. Rendered by layouts/AdminLayout.jsx.
import { BookOpen, ChartColumn, Inbox, Megaphone, MailQuestion, LayoutDashboard, ScrollText, Settings, ShieldCheck, UserCog, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { Link, NavLink } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { LogoMark } from 'components/shared/Logo/Logo'
import { useViewRole } from 'helpers/viewAs'
import { ADMIN_ROLE, homeFor, urls } from 'routes/url'
import './appSidebar.css'

/**
 * Admin sidebar. Reads the signed-in user and the number of unattended conversations. Takes no props.
 * Used in: layouts/AdminLayout.jsx
 */
export default function AppSidebar() {
  const { t } = useTranslation()
  const user = useSelector((store) => store.auth.user)
  // Conversations where the customer spoke last: the number shown on Inbox (hidden at 0).
  const unattended = useSelector((store) => store.conversation.overview?.unattended ?? 0)
  const { role } = useViewRole()
  const isAdmin = role === ADMIN_ROLE

  // Groups of links. The admin pages are the same ones the router allows (routes/index.jsx AdminOnly); an agent gets the inbox
  // and a link to the public help center. `adminChip` puts the small "Admin" tag next to the group name.
  const groups = isAdmin
    ? [
        {
          id: 'work',
          items: [
            { to: urls.dashboard, label: t('admin.nav.dashboard'), icon: LayoutDashboard },
            { to: urls.inbox, label: t('admin.nav.inbox'), icon: Inbox, count: unattended },
            { to: urls.contacts, label: t('admin.nav.contacts'), icon: Users },
          ],
        },
        {
          id: 'grow',
          items: [
            { to: urls.campaigns, label: t('admin.nav.campaigns'), icon: Megaphone },
            { to: urls.demoRequests, label: t('admin.nav.demoRequests'), icon: MailQuestion },
          ],
        },
        { id: 'analyze', items: [{ to: urls.reports, label: t('admin.nav.insights'), icon: ChartColumn }] },
        {
          id: 'configuration',
          adminChip: true,
          items: [
            { to: urls.team, label: t('admin.nav.team'), icon: UserCog },
            { to: urls.activityLog, label: t('admin.nav.activityLog'), icon: ScrollText },
            { to: urls.helpCenterAdmin, label: t('admin.nav.helpCenter'), icon: BookOpen },
            { to: urls.settings, label: t('admin.nav.settings'), icon: Settings },
          ],
        },
      ]
    : [
        { id: 'work', items: [{ to: urls.agentInbox, label: t('admin.nav.inbox'), icon: Inbox, count: unattended }] },
        { id: 'support', items: [{ to: urls.helpCenter, label: t('admin.nav.helpCenter'), icon: BookOpen }] },
      ]
  // The brand opens the user's own start page inside the app (never the public website).
  const homePath = isAdmin ? homeFor(user) : urls.agentInbox
  const roleLabel = isAdmin ? t('roles.admin') : t('roles.agent')

  return (
    <aside className="app-sidebar">
      <Link to={homePath} className="app-sidebar-brand" title={isAdmin ? t('admin.nav.goDashboard') : t('admin.nav.goInbox')}>
        <LogoMark size={28} />
        <div>
          <strong>{user?.workspace ?? 'Vartiq'}</strong>
          <span>{roleLabel}</span>
        </div>
      </Link>

      <nav className="app-sidebar-nav" aria-label={roleLabel}>
        {groups.map((group) => (
          <div key={group.id} className="app-sidebar-group">
            <p className="app-sidebar-group-label">
              <span>{t(`admin.nav.groups.${group.id}`)}</span>
              {group.adminChip && <span className="app-sidebar-chip">{t('roles.admin')}</span>}
            </p>
            {group.items.map(({ to, label, icon: Icon, count }) => (
              <NavLink key={to} to={to} end={to === urls.dashboard} title={label} className={({ isActive }) => (isActive ? 'is-active' : '')}>
                <Icon size={18} aria-hidden="true" />
                <span className="app-sidebar-label">{label}</span>
                {count > 0 && (
                  <span className="app-sidebar-count" aria-label={t('admin.nav.unattendedCount', { count })}>
                    {count}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="app-sidebar-user">
        <Avatar name={user?.name ?? t('common.you')} src={user?.avatar} size="md" />
        <div>
          <strong>{user?.name ?? t('common.you')}</strong>
          <span title={user?.email}>
            {user?.email ?? (
              <>
                <ShieldCheck size={13} aria-hidden="true" /> {isAdmin ? t('admin.nav.adminAccess') : t('admin.nav.agentAccess')}
              </>
            )}
          </span>
        </div>
      </div>
    </aside>
  )
}
