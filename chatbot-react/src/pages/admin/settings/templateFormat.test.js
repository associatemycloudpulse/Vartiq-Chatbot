// Tests for the WhatsApp template helpers (pages/admin/settings/templateFormat.js). Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { previewText, templateName, templateStatus, variableCount } from './templateFormat'

describe('templateStatus', () => {
  test('gives each review state its words and colour', () => {
    expect(templateStatus('APPROVED')).toEqual({ label: 'Approved', badge: 'badge badge-green tag-dot' })
    expect(templateStatus('PENDING').label).toBe('Waiting for Meta')
    expect(templateStatus('REJECTED').badge).toContain('badge-red')
  })

  test('shows an unknown state readably in grey instead of hiding it', () => {
    expect(templateStatus('PENDING_DELETION')).toEqual({ label: 'Pending deletion', badge: 'badge tag-dot' })
    expect(templateStatus(undefined).label).toBe('Unknown')
  })
})

describe('variableCount', () => {
  test('counts different numbered variables, once each', () => {
    expect(variableCount('Hi there')).toBe(0)
    expect(variableCount('Hi {{1}}, order {{2}}.')).toBe(2)
    expect(variableCount('Hi {{1}}, thanks {{1}}.')).toBe(1)
    expect(variableCount('Hi {{name}}.')).toBe(0)
    expect(variableCount(undefined)).toBe(0)
  })
})

describe('previewText', () => {
  test('fills the variables with the sample values', () => {
    expect(previewText('Hi {{1}}, order {{2}} shipped. Bye {{1}}!', ['Asha', '4521'])).toBe('Hi Asha, order 4521 shipped. Bye Asha!')
  })

  test('leaves a variable as typed until it has a value', () => {
    expect(previewText('Hi {{1}}, order {{2}}.', ['Asha', '  '])).toBe('Hi Asha, order {{2}}.')
    expect(previewText('Hi {{1}}.')).toBe('Hi {{1}}.')
  })
})

describe('templateName', () => {
  test('makes a name Meta accepts', () => {
    expect(templateName('Order Shipped')).toBe('order_shipped')
    expect(templateName('promo-2026!')).toBe('promo_2026_')
    expect(templateName('already_ok_1')).toBe('already_ok_1')
  })
})
