// AppSidebar: admin panel left navigation — brand with the current role, grouped page links, and a card with the signed-in user.
// The user card at the bottom opens My profile, Password & security and Log out (SidebarUser.jsx); the Dark Mode switch is in the top bar.
// Styled by components/sidebar/appSidebar.css. Rendered by layouts/AdminLayout.jsx.
import { BookOpen, ChartColumn, Inbox, Megaphone, MailQuestion, LayoutDashboard, ScrollText, Settings, ShieldCheck, UserCog, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { Link, NavLink } from 'react-router-dom'
import { LogoMark } from 'components/shared/Logo/Logo'
import { useViewRole } from 'helpers/viewAs'
import { isAdminRole, homeFor, urls } from 'routes/url'
import SidebarUser from './SidebarUser'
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
  const isAdmin = isAdminRole(role)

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
            ...(user?.permissions?.includes('roles:manage') ? [{ to: urls.roles, label: t('admin.nav.roles'), icon: ShieldCheck }] : []),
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
  const roleLabel = t(`roles.${role}`)

  return (
    <aside className="appSidebar">
      <Link to={homePath} className="appSidebarBrand" title={isAdmin ? t('admin.nav.goDashboard') : t('admin.nav.goInbox')}>
        <LogoMark size={28} />
        <div>
          <strong>{user?.workspace ?? 'Vartiq'}</strong>
          <span>{roleLabel}</span>
        </div>
      </Link>

      <nav className="appSidebarNav" aria-label={roleLabel}>
        {groups.map((group) => (
          <div key={group.id} className="appSidebarGroup">
            <p className="appSidebarGroupLabel">
              <span>{t(`admin.nav.groups.${group.id}`)}</span>
              {group.adminChip && <span className="appSidebarChip">{t('roles.admin')}</span>}
            </p>
            {group.items.map(({ to, label, icon: Icon, count }) => (
              <NavLink key={to} to={to} end={to === urls.dashboard} title={label} className={({ isActive }) => (isActive ? 'isActive' : '')}>
                <Icon size={18} aria-hidden="true" />
                <span className="appSidebarLabel">{label}</span>
                {count > 0 && (
                  <span className="appSidebarCount" aria-label={t('admin.nav.unattendedCount', { count })}>
                    {count}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <SidebarUser user={user} isAdmin={isAdmin} />
    </aside>
  )
}
