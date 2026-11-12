// Tests for pages/auth/signIn/loginApi.js: the sign-in call. Admins and agents both sign in on the one staff form (the same endpoint,
// the server decides the role), a customer (demo) account is refused there and the other way round. Run with `npm test`.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const apiPost = vi.fn()
vi.mock('services/httpServices', () => ({ apiPost: (...args) => apiPost(...args) }))

const { login } = await import('./loginApi')

const answer = (data) => ({ data: { data } })
const user = (role) => ({ id: 'u1', name: 'Ravi', email: 'ravi@example.com', role })

beforeEach(() => {
  apiPost.mockReset()
})

describe('staff form', () => {
  test.each(['admin', 'agent'])('a %s signs in at the one staff endpoint and gets the session', async (role) => {
    apiPost.mockResolvedValueOnce(answer({ user: user(role) }))
    expect(await login('staff', 'ravi@example.com', 'Secret@123')).toEqual({ user: user(role) })
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(apiPost).toHaveBeenCalledWith('auth/admin/login', { email: 'ravi@example.com', password: 'Secret@123' })
  })

  test('an agent is not signed out again (no logout call)', async () => {
    apiPost.mockResolvedValueOnce(answer({ user: user('agent') }))
    await login('staff', 'ravi@example.com', 'Secret@123')
    expect(apiPost).not.toHaveBeenCalledWith('auth/logout', expect.anything())
  })

  test('a customer (demo) account is refused and the session the server started is ended', async () => {
    apiPost.mockResolvedValueOnce(answer({ user: user('demo') })).mockResolvedValueOnce(answer({}))
    await expect(login('staff', 'ravi@example.com', 'Secret@123')).rejects.toMatchObject({ kind: 'role', message: 'auth.wrongRoleStaff' })
    expect(apiPost).toHaveBeenLastCalledWith('auth/logout', {})
  })

  test('a wrong password is a credentials error', async () => {
    apiPost.mockRejectedValueOnce({ response: { status: 401 } })
    await expect(login('staff', 'ravi@example.com', 'nope')).rejects.toMatchObject({ kind: 'credentials', message: 'auth.invalidCredentials' })
  })
})

describe('customer form', () => {
  test('a demo account signs in at the customer endpoint', async () => {
    apiPost.mockResolvedValueOnce(answer({ user: user('demo') }))
    expect(await login('customer', 'ravi@example.com', 'Secret@123')).toEqual({ user: user('demo') })
    expect(apiPost).toHaveBeenCalledWith('auth/customer/login', expect.anything())
  })

  test.each(['admin', 'agent'])('a %s is refused and the session the server started is ended', async (role) => {
    apiPost.mockResolvedValueOnce(answer({ user: user(role) })).mockResolvedValueOnce(answer({}))
    await expect(login('customer', 'ravi@example.com', 'Secret@123')).rejects.toMatchObject({ kind: 'role', message: 'auth.wrongRoleCustomer' })
    expect(apiPost).toHaveBeenLastCalledWith('auth/logout', {})
  })
})
