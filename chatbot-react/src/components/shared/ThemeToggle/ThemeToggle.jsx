// ThemeToggle: icon button that cycles the site theme through Light, Dark and System (follows the operating system).
// Styled by global `.theme-toggle` / `.icon-btn` classes in `assets/css/style.css` (no own CSS file).
// Rendered by `components/header/Header.jsx`, `layouts/AuthLayout.jsx` and `components/sidebar/AppSidebar.jsx`.
import { useSyncExternalStore } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { getThemePreference, setTheme, subscribeTheme, THEME_PREFERENCES } from 'helpers/theme'

// Icon for each preference; the wording is `theme.<preference>` in locales/en.json. Used in: this file (button).
const PREFERENCES = {
  light: { Icon: Sun },
  dark: { Icon: Moon },
  system: { Icon: Monitor },
}

/**
 * Theme button showing the current preference; each click moves to the next one (light → dark → system).
 * Props: `className` – extra classes added to the button.
 * Used in: `components/header/Header.jsx`, `layouts/AuthLayout.jsx`,
 * `components/sidebar/AppSidebar.jsx` (className="app-sidebar-theme")
 */
export default function ThemeToggle({ className = '' }) {
  const { t } = useTranslation()
  // Saved preference from `helpers/theme`; re-renders automatically whenever the theme changes anywhere.
  const preference = useSyncExternalStore(subscribeTheme, getThemePreference)
  const next = THEME_PREFERENCES[(THEME_PREFERENCES.indexOf(preference) + 1) % THEME_PREFERENCES.length]
  const { Icon } = PREFERENCES[preference]
  const label = t(`theme.${preference}`)

  return (
    <button
      type="button"
      className={`icon-btn theme-toggle ${className}`.trim()}
      aria-label={t('theme.switch', { current: label, next: t(`theme.${next}`) })}
      title={label}
      onClick={() => setTheme(next)}
    >
      <Icon key={preference} size={18} />
    </button>
  )
}
