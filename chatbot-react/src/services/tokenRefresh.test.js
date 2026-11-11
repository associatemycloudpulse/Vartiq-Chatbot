// @vitest-environment jsdom
// Tests for services/tokenRefresh.js: one renewal at a time, the new tokens are saved, a refusal means "sign in again", a lost
// connection does not, and another tab that renewed first is picked up. Run with `npm test`.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const post = vi.fn()
vi.mock('axios', () => ({ default: { create: () => ({ post }) } }))

let tokenRefresh
let authToken
let session

beforeEach(async () => {
  vi.resetModules()
  post.mockReset()
  localStorage.clear()
  tokenRefresh = await import('./tokenRefresh')
  authToken = await import('./authToken')
  session = await import('./session')
  session.setSessionActive(true)
})
afterEach(() => {
  tokenRefresh.cancelRenewal()
  vi.useRealTimers()
})

const reply = (data) => ({ data: { data } })
const refused = (status) => Object.assign(new Error('no'), { response: { status } })

describe('refreshSession', () => {
  test('sends the saved refresh token, keeps the new tokens and the expiry, and tells the listeners', async () => {
    authToken.setSessionTokens({ token: 'old-a', refreshToken: 'old-r' })
    post.mockResolvedValue(reply({ token: 'new-a', refreshToken: 'new-r', accessExpiresAt: Date.now() + 15 * 60 * 1000 }))
    const renewed = vi.fn()
    tokenRefresh.onSessionRenewed(renewed)
    expect(await tokenRefresh.refreshSession()).toBe('ok')
    expect(post).toHaveBeenCalledWith('auth/refresh', { refreshToken: 'old-r' })
    expect(authToken.getAuthToken()).toBe('new-a')
    expect(authToken.getRefreshToken()).toBe('new-r')
    expect(authToken.getAccessExpiresAt()).toBeGreaterThan(Date.now())
    expect(renewed).toHaveBeenCalledTimes(1)
  })

  test('with no saved token (cookies do the work) the body is empty and nothing secret is stored', async () => {
    post.mockResolvedValue(reply({ accessExpiresAt: Date.now() + 1000 * 60 * 15 }))
    expect(await tokenRefresh.refreshSession()).toBe('ok')
    expect(post).toHaveBeenCalledWith('auth/refresh', {})
    expect(authToken.getAuthToken()).toBe('')
    expect(authToken.getRefreshToken()).toBe('')
  })

  test('callers at the same moment share one request (a refresh token works only once)', async () => {
    post.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(reply({})), 10)))
    const results = await Promise.all([tokenRefresh.refreshSession(), tokenRefresh.refreshSession(), tokenRefresh.refreshSession()])
    expect(results).toEqual(['ok', 'ok', 'ok'])
    expect(post).toHaveBeenCalledTimes(1)
  })

  test('401 means denied; any other failure (no connection, 5xx) is only an error, not a sign-out', async () => {
    post.mockRejectedValueOnce(refused(401))
    expect(await tokenRefresh.refreshSession()).toBe('denied')
    post.mockRejectedValueOnce(refused(503))
    expect(await tokenRefresh.refreshSession()).toBe('error')
    post.mockRejectedValueOnce(new Error('Network Error'))
    expect(await tokenRefresh.refreshSession()).toBe('error')
  })

  test('when another tab already renewed, the newer refresh token is tried once', async () => {
    authToken.setSessionTokens({ refreshToken: 'first' })
    post.mockImplementationOnce(async () => {
      authToken.setSessionTokens({ refreshToken: 'from-other-tab' })
      throw refused(401)
    })
    post.mockResolvedValueOnce(reply({ refreshToken: 'next' }))
    expect(await tokenRefresh.refreshSession()).toBe('ok')
    expect(post).toHaveBeenLastCalledWith('auth/refresh', { refreshToken: 'from-other-tab' })
  })

  test('if the newer token is refused too it stops there (no loop)', async () => {
    authToken.setSessionTokens({ refreshToken: 'first' })
    post.mockImplementationOnce(async () => {
      authToken.setSessionTokens({ refreshToken: 'second' })
      throw refused(401)
    })
    post.mockRejectedValue(refused(401))
    expect(await tokenRefresh.refreshSession()).toBe('denied')
    expect(post).toHaveBeenCalledTimes(2)
  })
})

describe('scheduleRenewal', () => {
  test('renews a minute before the access token ends', async () => {
    vi.useFakeTimers()
    post.mockResolvedValue(reply({}))
    tokenRefresh.scheduleRenewal(Date.now() + 15 * 60 * 1000)
    await vi.advanceTimersByTimeAsync(13 * 60 * 1000)
    expect(post).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000)
    expect(post).toHaveBeenCalledTimes(1)
  })

  test('a refused renewal tells the app to sign out; a lost connection tries again soon instead', async () => {
    vi.useFakeTimers()
    const expired = vi.fn()
    window.addEventListener('chatbot:session-expired', expired)
    post.mockRejectedValueOnce(refused(503))
    tokenRefresh.scheduleRenewal(Date.now() + 2 * 60 * 1000)
    await vi.advanceTimersByTimeAsync(61 * 1000)
    expect(expired).not.toHaveBeenCalled()
    post.mockRejectedValueOnce(refused(401))
    await vi.advanceTimersByTimeAsync(40 * 1000)
    expect(post).toHaveBeenCalledTimes(2)
    expect(expired).toHaveBeenCalledTimes(1)
    window.removeEventListener('chatbot:session-expired', expired)
  })

  test('nothing is scheduled without a time, and after sign-out the renewal is cancelled', async () => {
    vi.useFakeTimers()
    tokenRefresh.scheduleRenewal(0)
    tokenRefresh.scheduleRenewal(Date.now() + 5 * 60 * 1000)
    tokenRefresh.cancelRenewal()
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
    expect(post).not.toHaveBeenCalled()
  })

  test('a renewal is skipped when nobody is signed in any more', async () => {
    vi.useFakeTimers()
    tokenRefresh.scheduleRenewal(Date.now() + 2 * 60 * 1000)
    session.setSessionActive(false)
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000)
    expect(post).not.toHaveBeenCalled()
  })
})

describe('authToken', () => {
  test('clearAuthToken forgets the access token, the refresh token and the expiry', () => {
    authToken.setSessionTokens({ token: 'a', refreshToken: 'r', accessExpiresAt: 123 })
    authToken.clearAuthToken()
    expect([authToken.getAuthToken(), authToken.getRefreshToken(), authToken.getAccessExpiresAt()]).toEqual(['', '', 0])
  })

  test('a reply without a part leaves the saved part alone', () => {
    authToken.setSessionTokens({ token: 'a', refreshToken: 'r' })
    authToken.setSessionTokens({ accessExpiresAt: 99 })
    expect(authToken.getAuthToken()).toBe('a')
    expect(authToken.getRefreshToken()).toBe('r')
  })
})
