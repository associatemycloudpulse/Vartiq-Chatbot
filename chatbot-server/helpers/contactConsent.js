// Channel-by-channel marketing consent and phone rules for contacts. Pure functions (no database), so the bulk import and the
// campaign senders judge a contact the same way.
// Imported by tests/contactConsent.test.js.
import { parsePhoneNumberFromString } from 'libphonenumber-js'
import constant from './constant.js'

const { channels, statuses } = constant.contactConsent

/**
 * A phone number in international form ('+919876543210'), or null when it is not a real number. A number without '+' is read in
 * `defaultCountry` (an ISO code such as 'IN'); without one it must carry its country code.
 * Used in: this file (canMarket).
 */
export const normalizePhone = (value, defaultCountry) => {
  const text = String(value ?? '').trim()
  if (!text) return null
  const parsed = parsePhoneNumberFromString(text, defaultCountry)
  return parsed?.isValid() ? parsed.number : null
}

/**
 * Reads a consent cell ('yes', 'Opted in', 'TRUE', 'no', 'unsubscribed', ...) as 'opted_in', 'opted_out', 'unknown' (blank), or
 * null when the value is not understood (the import reports it as an unsupported value).
 * Used in: tests/contactConsent.test.js.
 */
export const parseConsent = (value) => {
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return 'unknown'
  if (['yes', 'y', 'true', '1', 'opted in', 'opted_in', 'optin', 'opt-in', 'subscribed', 'consent', 'granted'].includes(text)) return 'opted_in'
  if (['no', 'n', 'false', '0', 'opted out', 'opted_out', 'optout', 'opt-out', 'unsubscribed', 'declined', 'revoked'].includes(text)) return 'opted_out'
  return null
}

/**
 * When the contact was suppressed on a channel (a Date), or null. Email keeps its own `unsubscribedAt` (set by the unsubscribe
 * link, read by campaigns); WhatsApp and SMS use `suppressedAt`.
 * Used in: this file (canMarket).
 */
export const suppressedOn = (contact, channel) => (channel === 'email' ? contact?.unsubscribedAt : contact?.suppressedAt?.[channel]) ?? null

/**
 * Whether the contact may receive marketing on `channel`: they must have a usable address for it (a valid email, or a valid phone
 * number), recorded consent 'opted_in', and no unsubscribe / suppression. Having been uploaded is never enough. A contact that is
 * not eligible can still live in the CRM.
 * Used in: tests/contactConsent.test.js.
 */
export const canMarket = (contact, channel) => {
  if (!channels.includes(channel) || !contact) return false
  if (suppressedOn(contact, channel)) return false
  if (contact.consent?.[channel]?.status !== 'opted_in') return false
  if (channel === 'email') return Boolean(contact.email)
  return Boolean(normalizePhone(contact.phone))
}

/**
 * The consent a contact ends up with when an upload brings `incoming` ({ status, source, at, evidence }) for a channel that
 * currently holds `current`. A blank / unknown upload keeps what is there; an upload can record an opt-in or opt-out, but can
 * never switch on a channel the contact is suppressed on (see suppressedOn, checked by the caller). Used in: tests/contactConsent.test.js.
 */
export const mergeConsent = (current, incoming) => {
  if (!incoming || !statuses.includes(incoming.status) || incoming.status === 'unknown') return current
  return { status: incoming.status, source: incoming.source ?? '', at: incoming.at ?? new Date(), evidence: incoming.evidence ?? '' }
}
