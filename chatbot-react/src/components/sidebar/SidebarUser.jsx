// SidebarUser: the signed-in user's card at the bottom of the admin sidebar. It is a button that opens a small menu above it with
// My profile, Password & security and Log out (these used to be in the top bar's profile menu, which now only has the Dark Mode
// switch). Escape, a press outside or choosing a link closes it.
// Styled by components/sidebar/appSidebar.css (.sidebarProfile, .sidebarMenu). Rendered by components/sidebar/AppSidebar.jsx.
import { useEffect, useRef, useState } from 'react'
import { ChevronsUpDown, LogOut, ShieldCheck, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { profileFor, urls } from 'routes/url'

/**
 * Props: `user` (the signed-in user from the store) and `isAdmin` (picks the access line shown when there is no email).
 * Used in: components/sidebar/AppSidebar.jsx
 */
export default function SidebarUser({ user, isAdmin }) {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const profilePath = profileFor(user)
  const name = user?.name ?? t('common.you')
  const onSecurity = pathname === profilePath && search.includes('section=password')
  const onProfile = pathname === profilePath && !onSecurity

  // While open: close on Escape (focus returns to the card) or a press outside.
  useEffect(() => {
    if (!open) return undefined
    const onPress = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('.appSidebarUser')?.focus()
    }
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const close = () => setOpen(false)
  const secondLine = user?.email ?? (isAdmin ? t('admin.nav.adminAccess') : t('admin.nav.agentAccess'))

  return (
    <div className="sidebarProfile" ref={root}>
      <button
        type="button"
        className="appSidebarUser isButton"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={name}
        title={name}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={name} src={user?.avatar} size="md" />
        <div>
          <strong>{name}</strong>
          <span title={user?.email}>{secondLine}</span>
        </div>
        <ChevronsUpDown size={16} aria-hidden="true" className="sidebarProfileChevron" />
      </button>

      {open && (
        <nav className="sidebarMenu" aria-label={t('admin.profileMenu.title')}>
          <p className="sidebarMenuHead">
            <strong>{name}</strong>
            <small>{secondLine}</small>
          </p>
          <Link to={profilePath} className={onProfile ? 'sidebarMenuItem isCurrent' : 'sidebarMenuItem'} onClick={close}>
            <UserRound size={18} aria-hidden="true" />
            {t('admin.nav.profile')}
          </Link>
          <Link to={`${profilePath}?section=password`} className={onSecurity ? 'sidebarMenuItem isCurrent' : 'sidebarMenuItem'} onClick={close}>
            <ShieldCheck size={18} aria-hidden="true" />
            {t('admin.profileMenu.security')}
          </Link>
          <Link to={urls.logout} className="sidebarMenuItem isLogout" onClick={close}>
            <LogOut size={18} aria-hidden="true" />
            {t('admin.nav.logout')}
          </Link>
        </nav>
      )}
    </div>
  )
}
