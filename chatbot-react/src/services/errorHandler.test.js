// Tests for services/errorHandler.js: the message people see for each kind of failed request, and the one-time
// "session ended" notice. Run with `npm test`.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { getErrorMessage, isAbortError, rememberSessionExpired, takeSessionExpired } from './errorHandler'

const http = (status, data) => ({ response: { status, data } })

describe('getErrorMessage', () => {
  test('keeps the server message, whatever the status', () => {
    expect(getErrorMessage(http(400, { message: 'Email is not valid.' }))).toBe('Email is not valid.')
    expect(getErrorMessage(http(403, { message: 'Not allowed.' }))).toBe('Not allowed.')
    expect(getErrorMessage(http(503, { message: 'Took too long.' }))).toBe('Took too long.')
  })

  test('keeps a message a thunk already rejected with', () => {
    expect(getErrorMessage('Contact not found.')).toBe('Contact not found.')
  })

  test('maps a lost connection and a timeout to their texts', () => {
    expect(getErrorMessage({ code: 'ERR_NETWORK' })).toBe('errors.network')
    expect(getErrorMessage({ code: 'ECONNABORTED', message: 'timeout of 35000ms exceeded' })).toBe('errors.timeout')
  })

  test('maps an answer without a message by status, never to the axios text', () => {
    const technical = { message: 'Request failed with status code 502' }
    expect(getErrorMessage({ ...technical, ...http(502, '<html>Bad gateway</html>') })).toBe('errors.server')
    expect(getErrorMessage({ ...technical, ...http(504) })).toBe('errors.timeout')
    expect(getErrorMessage({ ...technical, ...http(401, {}) })).toBe('errors.sessionExpired')
    expect(getErrorMessage({ ...technical, ...http(403, {}) })).toBe('errors.forbidden')
    expect(getErrorMessage({ ...technical, ...http(413) })).toBe('errors.tooLarge')
    expect(getErrorMessage({ ...technical, ...http(429) })).toBe('errors.tooManyRequests')
    expect(getErrorMessage({ ...technical, ...http(418) })).toBe('common.somethingWrong')
  })

  test('hides the text of a code error but keeps a thrown translation key', () => {
    expect(getErrorMessage(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe('common.somethingWrong')
    expect(getErrorMessage(new Error('errors.offline'))).toBe('errors.offline')
    expect(getErrorMessage(undefined)).toBe('common.somethingWrong')
  })
})

describe('isAbortError', () => {
  test('recognises a cancelled request', () => {
    expect(isAbortError({ name: 'AbortError' })).toBe(true)
    expect(isAbortError({ code: 'ERR_CANCELED' })).toBe(true)
    expect(isAbortError(new Error('boom'))).toBe(false)
  })
})

describe('session ended notice', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('is given once, then forgotten', () => {
    const store = new Map()
    vi.stubGlobal('sessionStorage', {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    })
    expect(takeSessionExpired()).toBe(false)
    rememberSessionExpired()
    expect(takeSessionExpired()).toBe(true)
    expect(takeSessionExpired()).toBe(false)
  })

  test('does not fail when storage is blocked', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {},
    })
    expect(() => rememberSessionExpired()).not.toThrow()
    expect(takeSessionExpired()).toBe(false)
  })
})
