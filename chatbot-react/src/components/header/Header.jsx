// Header: the sticky top bar of the public website (logo, main nav, auth buttons, three-dot preferences menu, mobile menu).
// Styled by `components/header/header.css`. Rendered by `layouts/PublicLayout.jsx`.
import { useEffect, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { useDispatch, useSelector } from 'react-redux'
import { useTranslation } from 'react-i18next'
import { Link, NavLink } from 'react-router-dom'
import Logo from 'components/shared/Logo/Logo'
import { urls } from 'routes/url'
import { toggleMobileMenu } from 'store/slices/homeSlice'
import { NAV_LINKS } from 'utils/constants/constants'
import MoreMenu from './MoreMenu'
import './header.css'

/**
 * Public site header. Visitors see "Sign in" (the customer / demo sign-in) and "Sign up" (the demo request form: an account is created
 * only after an admin approves the request); a signed-in account sees a link to its own start page.
 * Staff still sign in by typing their own sign-in address.
 */
export default function Header() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const mobileMenuOpen = useSelector((store) => store.home.mobileMenuOpen)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header className={scrolled ? 'site-header is-scrolled' : 'site-header'}>
      <div className="container site-header-inner">
        <Logo />

        <nav className="site-nav" aria-label={t('nav.main')}>
          {NAV_LINKS.map((link) => (
            <NavLink key={link.to} to={link.to} className={({ isActive }) => (isActive ? 'is-active' : '')}>
              {t(link.label)}
            </NavLink>
          ))}
        </nav>

        <div className="site-header-actions">
          <Link to={urls.customerLogin} className="btn btn-outline btn-pill header-demo">
            {t('nav.signIn')}
          </Link>
          <Link to={urls.contactUs} className="btn btn-primary btn-pill header-demo">
            {t('nav.signUp')}
          </Link>
          <MoreMenu />
          <button
            type="button"
            className="icon-btn header-menu-btn"
            aria-label={mobileMenuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={mobileMenuOpen}
            onClick={() => dispatch(toggleMobileMenu())}
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="mobile-menu">
          <nav className="container" aria-label={t('nav.mobile')}>
            {NAV_LINKS.map((link) => (
              <NavLink key={link.to} to={link.to}>
                {t(link.label)}
              </NavLink>
            ))}
            <NavLink to={urls.customerLogin}>{t('nav.signIn')}</NavLink>
            <NavLink to={urls.contactUs}>{t('nav.signUp')}</NavLink>
          </nav>
        </div>
      )}
    </header>
  )
}
