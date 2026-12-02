// Light/dark/system theme store: keeps the chosen preference, writes the resolved theme to `data-theme` on <html>, follows the
// operating system while the preference is "system", and notifies subscribers.
// Imported by: components/shared/ThemeToggle/ThemeToggle.jsx.
import { THEME_KEY } from 'utils/constants/constants'
import { applyPalette, subscribePalette } from './themePalette'

// Callbacks to run when the theme changes. Used in: this file (setTheme, subscribeTheme).
const listeners = new Set()

// Preferences in the order the toggle cycles through them. Used in: this file and components/shared/ThemeToggle/ThemeToggle.jsx.
export const THEME_PREFERENCES = ['light', 'dark', 'system']

// Matches when the operating system asks for a dark colour scheme. Used in: this file (resolveTheme, the change listener).
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

/**
 * The saved preference ('light', 'dark' or 'system'); anything else, or no saved value, means 'system'.
 * Used in: components/shared/ThemeToggle/ThemeToggle.jsx (useSyncExternalStore snapshot) and this file (setTheme).
 */
export const getThemePreference = () => {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEME_PREFERENCES.includes(saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

// The theme actually shown for a preference: 'system' follows the operating system. Used in: this file (applyTheme).
const resolveTheme = (preference) => (preference === 'system' ? (systemDark.matches ? 'dark' : 'light') : preference)

/**
 * Returns the theme being shown ('light' or 'dark') from <html data-theme>.
 */
export const getTheme = () => document.documentElement.dataset.theme ?? 'light'

// Writes the resolved theme to <html> and the browser theme-color meta, then notifies listeners.
// Used in: this file (setTheme and the operating-system change listener).
function applyTheme(preference) {
  const theme = resolveTheme(preference)
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111827' : '#f8fafc')
  // The chosen colour palette (helpers/themePalette.js) is worked out for this mode and written over the stylesheet's colours.
  applyPalette(theme)
  listeners.forEach((listener) => listener())
}

/**
 * Saves a preference ('light', 'dark' or 'system') and applies it.
 * Used in: components/shared/ThemeToggle/ThemeToggle.jsx (toggle button).
 */
export function setTheme(preference) {
  try {
    localStorage.setItem(THEME_KEY, preference)
  } catch {
    // Storage can be blocked (private window); the theme still applies for this visit.
  }
  applyTheme(preference)
}

// A new palette (or a changed custom colour) is applied straight away, then the subscribers are told.
subscribePalette(() => applyTheme(getThemePreference()))

// First paint: index.html already applied the saved palette; this keeps the in-memory state in step with it.
applyPalette(getTheme())

// While the preference is "system", a change of the operating-system theme updates the page straight away.
systemDark.addEventListener('change', () => {
  if (getThemePreference() === 'system') applyTheme('system')
})

/**
 * Registers a callback for theme changes and returns an unsubscribe function.
 * Used in: components/shared/ThemeToggle/ThemeToggle.jsx (useSyncExternalStore, re-renders when theme changes).
 */
export function subscribeTheme(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
