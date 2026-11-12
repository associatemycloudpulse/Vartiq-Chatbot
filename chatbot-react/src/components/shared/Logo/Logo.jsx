// Logo: the Vartiq brand logo – `LogoMark` (gradient "V" with a chat-bubble SVG icon) and `Logo` (icon + "Vartiq" text, links home).
// Styled by `components/shared/Logo/logo.css`. Rendered by Header, Footer, AuthLayout (Logo) and AppSidebar (LogoMark).
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import './logo.css'

/**
 * SVG logo icon only. Props: `size` – width/height in px (default 28).
 * Used in: this file (inside `Logo`), `components/sidebar/AppSidebar.jsx` (sidebar brand, size 30)
 */
export function LogoMark({ size = 28 }) {
  // Unique ids so each SVG's gradients don't clash when several logos are on the page.
  const id = useId()
  const blue = `${id}-blue`
  const violet = `${id}-violet`

  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={blue} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#10b981" />
        </linearGradient>
        <linearGradient id={violet} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#10b981" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>
      <path d="M1.5 5.5h8.6L19 26.2l-3.4 3.3z" fill={`url(#${blue})`} />
      <path d="M15.6 29.5 19 26.2l3.5-8.8h-5.4z" fill={`url(#${violet})`} />
      <path
        d="M17 1.5h10a4.5 4.5 0 0 1 4.5 4.5v4a4.5 4.5 0 0 1-4.5 4.5h-5.2l-5.6 4.2 1.4-5A4.5 4.5 0 0 1 12.5 10V6A4.5 4.5 0 0 1 17 1.5z"
        fill={`url(#${violet})`}
      />
      <circle cx="17.4" cy="8" r="1.4" fill="#fff" />
      <circle cx="22" cy="8" r="1.4" fill="#fff" />
      <circle cx="26.6" cy="8" r="1.4" fill="#fff" />
    </svg>
  )
}

/**
 * Full logo (icon + wordmark) wrapped in a link. Props: `to` – link target (default '/'; `null` shows the logo as plain, unclickable text); `light` – adds `is-light` style.
 * Used in: `components/header/Header.jsx`, `components/footer/Footer.jsx`, `layouts/AuthLayout.jsx`
 */
export default function Logo({ to = '/', light = false }) {
  const { t } = useTranslation()
  if (to === null) {
    return (
      <span className={light ? 'logo is-static is-light' : 'logo is-static'}>
        <LogoMark />
        <span>Vartiq</span>
      </span>
    )
  }
  return (
    <Link to={to} className={light ? 'logo is-light' : 'logo'} aria-label={t('nav.logoHome')}>
      <LogoMark />
      <span>Vartiq</span>
    </Link>
  )
}
