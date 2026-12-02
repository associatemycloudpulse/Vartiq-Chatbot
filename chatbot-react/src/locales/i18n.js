// i18next setup: the English UI texts (en.json) and <html lang>.
// Imported by: main.jsx (once, before render) and plain JS files that build texts outside React (validation and toast
// messages, time formatting) through `i18n.t`.
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'

/**
 * Intl locale for dates and numbers: undefined, which keeps the browser's own format.
 * Used in: helpers/formatTime.js, helpers/snooze.js and pages that format dates.
 */
export const currentLocale = () => undefined

i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: 'en',
  fallbackLng: 'en',
  // The texts are bundled, so start synchronously: the very first render already has them.
  initAsync: false,
  // React already escapes rendered text.
  interpolation: { escapeValue: false },
  // One namespace only, so a ':' in a server message is plain text. Together with the default (an unknown key comes
  // back unchanged) this lets state hold either a key ('validation.validEmail') or a server message and render t(it).
  nsSeparator: false,
})

// <html lang> for screen readers, fonts and line breaking.
if (typeof document !== 'undefined') document.documentElement.lang = 'en'

export default i18n
