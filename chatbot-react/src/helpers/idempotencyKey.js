// Idempotency keys for create / save / send requests (chatbot-server middleware/idempotency.js). A form gets a random
// nonce when it opens; the key for a submit is that nonce plus a hash of what is being sent. Submitting the same
// content again — a retry after a timeout or a lost connection — reuses the key, so the server replays the first
// result instead of saving a second copy; changing the content gives a new key, so an edited form is a new request.
// Imported by: the forms and composers that create records (contacts, campaigns, ad sets, articles, categories,
// quick replies, agents, WhatsApp templates, demo requests, inbox replies, website chat start).
import { useCallback, useRef, useState } from 'react'

/**
 * A random id (a UUID where the browser offers one; plain http pages on a LAN address do not).
 * Used in: this file (useIdempotencyKey).
 */
const randomId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Short, stable hash of a string (cyrb53, 53 bits as hex). Only tells contents apart; it is not a security measure.
 * Used in: this file (useIdempotencyKey).
 */
const hashText = (text) => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

/**
 * Hook for one form or composer. `withKey(body)` returns `body` plus the `idempotencyKey` for submitting it (same body,
 * same key, until `renew()` is called). Call `renew()` after every successful submit, so sending the same content again
 * on purpose later (a new chat with the same text, launching an ad set again after cancelling it) is a new request
 * rather than a replay of the old one.
 * Used in: the components listed at the top of this file.
 */
export function useIdempotencyKey() {
  const [firstNonce] = useState(randomId)
  const nonce = useRef(firstNonce)
  const withKey = useCallback((body) => ({ ...body, idempotencyKey: `${nonce.current}-${hashText(JSON.stringify(body))}` }), [])
  const renew = useCallback(() => {
    nonce.current = randomId()
  }, [])
  return { withKey, renew }
}
