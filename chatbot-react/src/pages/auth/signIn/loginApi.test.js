// Tests for pages/auth/signIn/loginApi.js: the sign-in call, and that the tab a person signed in from is still checked.
// Run with `npm test`.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const apiPost = vi.fn()
vi.mock('services/httpServices', () => ({ apiPost: (...args) => apiPost(...args) }))

const { login } = await import('./loginApi')

const answer = (data) => ({ data: { data } })
const user = (role) => ({ id: 'u1', name: 'Ravi', email: 'ravi@example.com', role })

beforeEach(() => {
  apiPost.mockReset()
})

describe('login', () => {
  test('a right password gives the user', async () => {
    apiPost.mockResolvedValueOnce(answer({ user: user('agent') }))
    expect(await login('agent', 'ravi@example.com', 'Secret@123')).toEqual({ user: user('agent') })
  })

  test('the wrong tab is refused and the session the server started is ended', async () => {
    apiPost.mockResolvedValueOnce(answer({ user: user('agent') })).mockResolvedValueOnce(answer({}))
    await expect(login('admin', 'ravi@example.com', 'Secret@123')).rejects.toMatchObject({ kind: 'role' })
    expect(apiPost).toHaveBeenLastCalledWith('auth/logout', {})
  })
})
