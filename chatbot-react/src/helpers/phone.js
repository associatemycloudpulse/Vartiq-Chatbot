// Phone number helpers for the country-code picker: the country list (name, ISO code, dialing code), searching it, splitting a
// saved number into country + local part, and country-specific validation. Built on libphonenumber-js; no API calls.
// Imported by: components/shared/Form/PhoneInput.jsx, pages/admin/contacts/ContactFormModal.jsx, helpers/phone.test.js.
import { AsYouType, getCountries, getCountryCallingCode, isValidPhoneNumber, parsePhoneNumberFromString } from 'libphonenumber-js'

// Country shown first when nothing else says otherwise. Used in: this file (defaultCountry).
const FALLBACK_COUNTRY = 'IN'

/**
 * The country to start with: the region of the browser's language ("en-GB" -> GB) when it is a known country, else India.
 * Used in: components/shared/Form/PhoneInput.jsx.
 */
export const defaultCountry = () => {
  const region = globalThis.navigator?.language?.split('-')[1]?.toUpperCase()
  return region && getCountries().includes(region) ? region : FALLBACK_COUNTRY
}

/**
 * Every country as { iso, name, dial } sorted by name in `language` ("+91" is `dial`, a string). Names come from the
 * browser's Intl.DisplayNames, so they follow the page language.
 * Used in: components/shared/Form/PhoneInput.jsx.
 */
export const countryList = (language = 'en') => {
  let names
  try {
    names = new Intl.DisplayNames([language], { type: 'region' })
  } catch {
    names = null
  }
  return getCountries()
    .map((iso) => ({ iso, name: names?.of(iso) ?? iso, dial: `+${getCountryCallingCode(iso)}` }))
    .sort((a, b) => a.name.localeCompare(b.name, language))
}

/**
 * Countries matching the search text by name, ISO code ("in") or dialing code ("91" or "+91"); an empty search keeps all.
 * Used in: components/shared/Form/PhoneInput.jsx.
 */
export const searchCountries = (countries, query) => {
  const text = query.trim().toLowerCase().replace(/^\+/, '')
  if (!text) return countries
  return countries.filter(
    (country) => country.name.toLowerCase().includes(text) || country.iso.toLowerCase() === text || country.dial.slice(1).startsWith(text),
  )
}

/**
 * Splits a number into the two parts the invite API needs: "+919876543210" -> { countryCallingCode: '+91', mobileNumber: '9876543210' }.
 * Empty strings when it cannot be read. Used in: pages/admin/team/AgentFormModal.jsx.
 */
export const phoneParts = (value) => {
  const parsed = parsePhoneNumberFromString(String(value ?? '').trim())
  return parsed ? { countryCallingCode: `+${parsed.countryCallingCode}`, mobileNumber: parsed.nationalNumber } : { countryCallingCode: '', mobileNumber: '' }
}

/**
 * Splits a saved number into { country, national }: "+919876543210" -> { country: 'IN', national: '9876543210' }. A number
 * that cannot be placed keeps its digits with `fallback` as the country.
 * Used in: components/shared/Form/PhoneInput.jsx.
 */
export const splitPhone = (value, fallback) => {
  const text = String(value ?? '').trim()
  if (!text) return { country: fallback, national: '' }
  const parsed = parsePhoneNumberFromString(text, fallback)
  if (parsed?.country) return { country: parsed.country, national: parsed.nationalNumber }
  return { country: fallback, national: text.replace(/\D/g, '') }
}

/**
 * Joins a country and the typed local number into the value that is saved ("+919876543210"), or '' when no digits are typed.
 * Used in: components/shared/Form/PhoneInput.jsx.
 */
export const joinPhone = (country, national) => {
  const digits = national.replace(/\D/g, '')
  return digits ? `+${getCountryCallingCode(country)}${digits}` : ''
}

/**
 * Local number shown with that country's spacing as it is typed ("98765 43210").
 * Used in: components/shared/Form/PhoneInput.jsx.
 */
export const formatNational = (country, national) => new AsYouType(country).input(national.replace(/\D/g, ''))

/**
 * Whether `value` ("+919876543210") is a real number in `country`: right length and a prefix that country uses.
 * Used in: pages/admin/contacts/ContactFormModal.jsx.
 */
export const isValidPhone = (value, country) => isValidPhoneNumber(value, country)
