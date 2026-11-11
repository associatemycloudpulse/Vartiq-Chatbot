// Tests for helpers/contactLabel.js. Run with `npm test`.
import { describe, expect, it } from 'vitest'
import { contactHandle } from './contactLabel'

describe('contactHandle', () => {
  it('prefers the email address', () => {
    expect(contactHandle({ email: 'a@b.co', whatsappId: '911', messengerId: 'x' })).toBe('a@b.co')
  })

  it('shows the WhatsApp number with a plus sign', () => {
    expect(contactHandle({ whatsappId: '919876543210' })).toBe('+919876543210')
  })

  it('names the channel for Instagram and Messenger contacts', () => {
    expect(contactHandle({ instagramId: 'ig1' })).toBe('Instagram contact')
    expect(contactHandle({ messengerId: 'ps1' })).toBe('Messenger contact')
  })

  it('falls back to a dash', () => {
    expect(contactHandle({})).toBe('—')
  })
})
