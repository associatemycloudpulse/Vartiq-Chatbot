// Tests for the phone helpers behind the country-code picker. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { countryList, isValidPhone, joinPhone, searchCountries, splitPhone } from './phone'

const countries = countryList('en')

describe('searchCountries', () => {
  test('finds by name, ISO code and dialing code (with or without +)', () => {
    expect(searchCountries(countries, 'india').map((c) => c.iso)).toContain('IN')
    expect(searchCountries(countries, 'in').map((c) => c.iso)).toContain('IN')
    expect(searchCountries(countries, '+91').map((c) => c.iso)).toContain('IN')
    expect(searchCountries(countries, '44').map((c) => c.iso)).toContain('GB')
    expect(searchCountries(countries, 'zzzz')).toEqual([])
  })
})

describe('splitPhone / joinPhone', () => {
  test('round-trips an international number', () => {
    expect(splitPhone('+919876543210', 'US')).toEqual({ country: 'IN', national: '9876543210' })
    expect(joinPhone('IN', '98765 43210')).toBe('+919876543210')
    expect(joinPhone('IN', '')).toBe('')
  })
})

describe('isValidPhone', () => {
  test('checks the number against the chosen country', () => {
    expect(isValidPhone('+919876543210', 'IN')).toBe(true)
    expect(isValidPhone('+91123', 'IN')).toBe(false)
    expect(isValidPhone('+14155552671', 'US')).toBe(true)
  })
})
