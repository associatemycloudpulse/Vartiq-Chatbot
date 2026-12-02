// "My profile" page for every dashboard user (admin and agent): a menu on the left (personal details, notifications, password) and the chosen section on the right. Each section saves on its own. The open section is kept in the
// address ("?section=password"), so a link or a reload lands on the same one.
// Styled by ./profile.css (+ shared form / button styles).
// Rendered by src/routes/index.jsx at urls.profile ('/admin/profile') inside AdminLayout.
import { BadgeCheck, BellRing, KeyRound, PenLine, ShieldCheck, ShieldPlus, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { useViewRole } from 'helpers/viewAs'
import { isAdminRole } from 'routes/url'
import NotificationSection from './NotificationSection'
import PasswordSection from './PasswordSection'
import PersonalDetails from './PersonalDetails'
import SignatureSection from './SignatureSection'
import TwoStepSection from './TwoStepSection'
import VerificationSection from './VerificationSection'
import './profile.css'

// The menu: id (also the "?section=" value), icon, translation key of the label and the section it opens. Used in: this file.
const SECTIONS = [
  { id: 'details', icon: UserRound, label: 'profile.menu.details', Component: PersonalDetails },
  { id: 'notifications', icon: BellRing, label: 'profile.menu.notifications', Component: NotificationSection },
  { id: 'signature', icon: PenLine, label: 'profile.menu.signature', Component: SignatureSection },
  { id: 'verification', icon: BadgeCheck, label: 'profile.menu.verification', Component: VerificationSection },
  { id: 'password', icon: KeyRound, label: 'profile.menu.password', Component: PasswordSection },
  { id: 'twoStep', icon: ShieldPlus, label: 'profile.menu.twoStep', Component: TwoStepSection },
]

/**
 * My profile page: header, the section menu and the open section.
 * Used in: routes/index.jsx (lazy-loaded route for urls.profile).
 */
export default function Profile() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  // Admin and agent each see their own profile: the admin also names the workspace, the agent only their own details.
  const { role } = useViewRole()
  const isAdmin = isAdminRole(role)
  const sections = SECTIONS.filter((section) => !section.roles || section.roles.includes(role))
  const current = sections.find((section) => section.id === params.get('section')) ?? sections[0]
  const { Component } = current

  return (
    <div className="page profilePage">
      {/* Section: page header */}
      <div className="pageHeader">
        <div>
          <h1>{t('admin.nav.profile')}</h1>
          <p>{isAdmin ? t('profile.subtitleAdmin') : t('profile.subtitleAgent')}</p>
          <p className="profileRole">
            <ShieldCheck size={15} aria-hidden="true" />
            <span className={isAdmin ? 'profileRoleChip' : 'profileRoleChip isOk'}>
              {t(`roles.${role}`)}
            </span>
            {isAdmin ? t('admin.profileMenu.adminAccess') : t('admin.profileMenu.agentAccess')}
          </p>
        </div>
      </div>

      <div className="profileLayout">
        {/* Section: the menu (a column on wide screens, a scrolling row on phones) */}
        <nav className="profileMenuList" aria-label={t('profile.menu.label')}>
          {sections.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              className={id === current.id ? 'isActive' : ''}
              aria-current={id === current.id ? 'page' : undefined}
              onClick={() => setParams({ section: id }, { replace: true })}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{t(label)}</span>
            </button>
          ))}
        </nav>

        {/* Section: the open section; keyed so switching starts it fresh */}
        <div className="profilePanelWrap">
          <Component key={current.id} />
        </div>
      </div>
    </div>
  )
}
