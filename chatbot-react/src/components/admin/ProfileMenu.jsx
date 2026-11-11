// ProfileMenu: the signed-in user's button in the top bar (picture, name and role; the email address is not shown in the bar) and its drop-down list: My profile, password &
// security, Help center, a Dark Mode switch and Log out. The menu stays open after the Dark Mode switch is used; Escape or a press
// outside closes it.
// Styled by components/admin/profileMenu.css. Rendered by components/admin/AdminHeader.jsx.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, CircleHelp, LogOut, Moon, ShieldCheck, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { Link } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import { getTheme, setTheme, subscribeTheme } from 'helpers/theme'
import { useViewRole } from 'helpers/viewAs'
import { ADMIN_ROLE, profileFor, urls } from 'routes/url'
import './profileMenu.css'

/**
 * Profile button + drop-down. Takes no props; reads the user from the store.
 * Used in: components/admin/AdminHeader.jsx
 */
export default function ProfileMenu() {
  const { t } = useTranslation()
  const user = useSelector((store) => store.auth.user)
  const { role } = useViewRole()
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  // The theme that is showing right now ('light' or 'dark', also when the preference is "system").
  const dark = useSyncExternalStore(subscribeTheme, getTheme) === 'dark'
  // Admins manage the workspace help center; agents read the public one.
  const helpPath = role === ADMIN_ROLE ? urls.helpCenterAdmin : urls.helpCenter

  // While open: close on Escape (focus goes back to the button) or on a press outside the menu.
  useEffect(() => {
    if (!open) return undefined
    const onPress = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('.profile-trigger')?.focus()
    }
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const close = () => setOpen(false)

  return (
    <div className="profile" ref={root}>
      <button type="button" className="profile-trigger" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Avatar name={user?.name ?? t('common.you')} src={user?.avatar} size="md" />
        <span className="profile-trigger-text">
          <strong>{user?.name ?? t('common.you')}</strong>
          <span>{role === ADMIN_ROLE ? t('roles.admin') : t('roles.agent')}</span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className={open ? 'profile-chevron is-open' : 'profile-chevron'} />
      </button>

      {open && (
        <ul className="profile-menu" aria-label={t('admin.profileMenu.title')}>
          <li>
            <Link to={profileFor(user)} className="profile-item" onClick={close}>
              <UserRound size={22} aria-hidden="true" />
              <span>{t('admin.nav.profile')}</span>
            </Link>
          </li>
          <li>
            <Link to={`${profileFor(user)}?section=password`} className="profile-item" onClick={close}>
              <ShieldCheck size={22} aria-hidden="true" />
              <span>{t('admin.profileMenu.security')}</span>
            </Link>
          </li>
          <li>
            <Link to={helpPath} className="profile-item" onClick={close}>
              <CircleHelp size={22} aria-hidden="true" />
              <span>{t('admin.nav.helpCenter')}</span>
            </Link>
          </li>
          <li>
            <div className="profile-item">
              <Moon size={22} aria-hidden="true" />
              <span id="profile-dark-label">{t('admin.profileMenu.darkMode')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={dark}
                aria-labelledby="profile-dark-label"
                className={dark ? 'profile-switch is-on' : 'profile-switch'}
                onClick={() => setTheme(dark ? 'light' : 'dark')}
              >
                <span aria-hidden="true" />
              </button>
            </div>
          </li>
          <li>
            <Link to={urls.logout} className="profile-item is-logout">
              <LogOut size={22} aria-hidden="true" />
              <span>{t('admin.nav.logout')}</span>
            </Link>
          </li>
        </ul>
      )}
    </div>
  )
}
