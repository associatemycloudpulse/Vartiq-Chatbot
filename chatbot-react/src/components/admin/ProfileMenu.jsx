// ProfileMenu: the signed-in user's button in the top bar (picture, name and role) and its small drop-down, which holds the Dark
// Mode switch. My profile, Password & security and Log out are in the sidebar's user card (components/sidebar/SidebarUser.jsx) on
// desktop and tablets; on phones the bottom bar has no user card, so those three rows show here instead (.profilePhoneOnly).
// The menu stays open after the switch is used; Escape or a press outside closes it.
// Styled by components/admin/profileMenu.css. Rendered by components/admin/AdminHeader.jsx.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, LogOut, Moon, Palette, ShieldCheck, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { Link } from 'react-router-dom'
import Avatar from 'components/shared/Avatar/Avatar'
import ThemePanel from './ThemePanel'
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
  // The theme dialog (admin only). It is drawn on <body> so no header layer can hide it. Used in: the Theme row below.
  const [themeOpen, setThemeOpen] = useState(false)
  const isAdmin = role === ADMIN_ROLE
  const root = useRef(null)
  const profilePath = profileFor(user)
  const close = () => setOpen(false)
  // The theme that is showing right now ('light' or 'dark', also when the preference is "system").
  const dark = useSyncExternalStore(subscribeTheme, getTheme) === 'dark'

  // While open: close on Escape (focus goes back to the button) or on a press outside the menu.
  useEffect(() => {
    if (!open) return undefined
    const onPress = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('.profileTrigger')?.focus()
    }
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="profile" ref={root}>
      <button type="button" className="profileTrigger" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Avatar name={user?.name ?? t('common.you')} src={user?.avatar} size="md" />
        <span className="profileTriggerText">
          <strong>{user?.name ?? t('common.you')}</strong>
          <span>{isAdmin ? t('roles.admin') : t('roles.agent')}</span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className={open ? 'profileChevron isOpen' : 'profileChevron'} />
      </button>

      {open && (
        <ul className="profileMenu" aria-label={t('admin.profileMenu.title')}>
          <li className="profilePhoneOnly">
            <Link to={profilePath} className="profileItem" onClick={close}>
              <UserRound aria-hidden="true" />
              {t('admin.nav.profile')}
            </Link>
          </li>
          <li className="profilePhoneOnly">
            <Link to={`${profilePath}?section=password`} className="profileItem" onClick={close}>
              <ShieldCheck aria-hidden="true" />
              {t('admin.profileMenu.security')}
            </Link>
          </li>
          {isAdmin && (
            <li>
              <button
                type="button"
                className="profileItem profileButton"
                onClick={() => {
                  setOpen(false)
                  setThemeOpen(true)
                }}
              >
                <Palette aria-hidden="true" />
                <span>{t('admin.profileMenu.theme')}</span>
                <ChevronRight size={16} aria-hidden="true" className="profileRowChevron" />
              </button>
            </li>
          )}
          <li>
            <div className="profileItem">
              <Moon size={22} aria-hidden="true" />
              <span id="profileDarkLabel">{t('admin.profileMenu.darkMode')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={dark}
                aria-labelledby="profileDarkLabel"
                className={dark ? 'profileSwitch isOn' : 'profileSwitch'}
                onClick={() => setTheme(dark ? 'light' : 'dark')}
              >
                <span aria-hidden="true" />
              </button>
            </div>
          </li>
          <li className="profilePhoneOnly profileLogoutRow">
            <Link to={urls.logout} className="profileItem isLogout" onClick={close}>
              <LogOut aria-hidden="true" />
              {t('admin.nav.logout')}
            </Link>
          </li>
        </ul>
      )}

      {themeOpen && createPortal(<ThemePanel onClose={() => setThemeOpen(false)} />, document.body)}
    </div>
  )
}
