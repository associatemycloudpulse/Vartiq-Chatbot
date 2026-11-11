// MoreMenu: the three-dot (vertical) overflow button of the public header. Its drop-down holds the secondary website
// preferences: Display preferences (theme) and a link to the Help center. Nothing here calls the API: the theme is saved in the
// browser (helpers/theme.js).
// Styled by `components/header/header.css` (.more-menu*). Rendered by `components/header/Header.jsx`.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { LifeBuoy, Monitor, Moon, MoreVertical, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { getThemePreference, setTheme, subscribeTheme, THEME_PREFERENCES } from 'helpers/theme'
import { urls } from 'routes/url'

// Icon of each theme preference; the wording is `theme.<preference>` in locales/en.json. Used in: this file (Display preferences).
const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor }

/**
 * Three-dot button with a drop-down under it. Closes on Escape, on a press outside, and after the Help center link is followed.
 * Used in: components/header/Header.jsx.
 */
export default function MoreMenu() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  // Saved theme preference; re-renders whenever the theme changes anywhere (helpers/theme.js).
  const preference = useSyncExternalStore(subscribeTheme, getThemePreference)

  // While open: close on Escape (focus returns to the button) or on a press outside the menu.
  useEffect(() => {
    if (!open) return undefined
    const onPress = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('.more-menu-btn')?.focus()
    }
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="more-menu" ref={root}>
      <button
        type="button"
        className="icon-btn more-menu-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={t('nav.more')}
        title={t('nav.more')}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical size={20} />
      </button>

      {open && (
        <div className="more-menu-panel" role="group" aria-label={t('nav.more')}>
          {/* Section: Display preferences (theme) */}
          <div className="more-menu-row">
            <span className="more-menu-label">{t('nav.displayPreferences')}</span>
            <div className="more-menu-themes" role="radiogroup" aria-label={t('nav.displayPreferences')}>
              {THEME_PREFERENCES.map((option) => {
                const Icon = THEME_ICONS[option]
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={preference === option}
                    aria-label={t(`theme.${option}`)}
                    title={t(`theme.${option}`)}
                    className={preference === option ? 'more-menu-theme is-active' : 'more-menu-theme'}
                    onClick={() => setTheme(option)}
                  >
                    <Icon size={16} />
                  </button>
                )
              })}
            </div>
          </div>

          {/* Section: Help center */}
          <Link to={urls.helpCenter} className="more-menu-link" onClick={() => setOpen(false)}>
            <LifeBuoy size={16} /> {t('nav.helpCenter')}
          </Link>
        </div>
      )}
    </div>
  )
}
