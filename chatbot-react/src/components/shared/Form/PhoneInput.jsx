// PhoneInput: a country-code drop-down (flag + dialing code, searchable by country name, ISO code or dialing code) next to a
// local-number field. It reports one value, the full international number ("+919876543210"), or '' when nothing is typed.
// Styled by `.phone-input*` classes in `assets/css/style.css`. Rendered by `pages/admin/contacts/ContactFormModal.jsx`.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { countryList, defaultCountry, formatNational, joinPhone, searchCountries, splitPhone } from 'helpers/phone'
import 'flag-icons/css/flag-icons.min.css'

/**
 * Props: `value` – the saved number (any format; read once when the field first shows); `onChange(value, country)` – called on
 * every edit with the international number and the chosen country's ISO code; `hasError` – red border; `id` – for the label;
 * `onlyCountry` – an ISO code (e.g. 'IN'): the country is fixed to it and cannot be changed (unless the saved number belongs to another
 * country, which stays editable as it was).
 * Used in: pages/admin/contacts/ContactFormModal.jsx.
 */
export default function PhoneInput({ value, onChange, hasError = false, id, onlyCountry }) {
  const { t, i18n } = useTranslation()
  const countries = useMemo(() => countryList(i18n.resolvedLanguage), [i18n.resolvedLanguage])
  // Country and the local part typed so far, read from `value` once (later edits come from this component itself).
  const [{ country, national }, setState] = useState(() => {
    const split = splitPhone(value, onlyCountry ?? defaultCountry())
    return { country: split.country, national: formatNational(split.country, split.national) }
  })
  const [open, setOpen] = useState(false)
  // The country picker is locked while the field is limited to one country and the number is of that country.
  const locked = Boolean(onlyCountry) && country === onlyCountry
  const [query, setQuery] = useState('')
  const root = useRef(null)
  const dial = countries.find((item) => item.iso === country)?.dial ?? ''
  const shown = useMemo(() => searchCountries(countries, query), [countries, query])

  // While the list is open: close on Escape or a press outside.
  useEffect(() => {
    if (!open) return undefined
    const onPress = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  /** Stores the new country / local number and reports the international number. Used in: this file (both inputs). */
  const change = (nextCountry, nextNational) => {
    setState({ country: nextCountry, national: formatNational(nextCountry, nextNational) })
    onChange(joinPhone(nextCountry, nextNational), nextCountry)
  }

  return (
    <div className={hasError ? 'phone-input has-error' : 'phone-input'} ref={root}>
      <button
        type="button"
        className="phone-input-country"
        aria-haspopup={locked ? undefined : 'listbox'}
        aria-expanded={locked ? undefined : open}
        aria-label={t('phone.country')}
        disabled={locked}
        onClick={() => {
          setQuery('')
          setOpen((current) => !current)
        }}
      >
        <span className={`fi fi-${country.toLowerCase()}`} aria-hidden="true" />
        <span>{dial}</span>
        {!locked && <ChevronDown size={14} />}
      </button>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        className="phone-input-number"
        value={national}
        placeholder={t('phone.placeholder')}
        onChange={(event) => change(country, event.target.value)}
      />

      {open && !locked && (
        <div className="phone-input-panel">
          <div className="input-icon">
            <Search />
            <input
              className="input"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('phone.search')}
              aria-label={t('phone.search')}
            />
          </div>
          <ul role="listbox" aria-label={t('phone.country')}>
            {shown.length === 0 && <li className="phone-input-empty muted text-sm">{t('phone.noMatch')}</li>}
            {shown.map((item) => (
              <li key={item.iso} role="option" aria-selected={item.iso === country}>
                <button
                  type="button"
                  className={item.iso === country ? 'phone-input-option is-active' : 'phone-input-option'}
                  onClick={() => {
                    change(item.iso, national)
                    setOpen(false)
                  }}
                >
                  <span className={`fi fi-${item.iso.toLowerCase()}`} aria-hidden="true" />
                  <span className="phone-input-name">{item.name}</span>
                  <span className="muted">{item.dial}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
