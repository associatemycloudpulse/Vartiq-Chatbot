// Tests for changing the password from inside the app: the current password must be right, the new one strong and
// different, this browser stays signed in (fresh token and cookie) and the account's other sessions are signed out.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx

before(async () => {
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})

const api = () => request(ctx.baseUrl)
const OLD = 'Test@12345'
const NEW = 'Brand#New789'
const as = (token) => ({ Authorization: `Bearer ${token}` })
// The confirmation defaults to the new password, as the dashboard form sends it; a test can pass its own.
const change = (body, token = fx.tokens.admin) => api().post('/v1/profile/change-password').set(as(token)).send({ confirmPassword: body.newPassword, ...body })
const login = (password, email = 'admin@test.io') => api().post('/v1/auth/admin/login').send({ email, password })

describe('POST /profile/change-password', () => {
  test('changes the password, answers with a working new session and signs the older sessions out', async () => {
    // A second device is signed in with a token issued a minute ago.
    const jwt = (await import('jsonwebtoken')).default
    const otherDevice = jwt.sign({ id: fx.users.admin.id, iat: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { expiresIn: '7d' })
    assert.equal((await api().get('/v1/auth/me').set(as(otherDevice))).status, 200)

    const res = await change({ currentPassword: OLD, newPassword: NEW })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.token, undefined, 'the token is only in the cookie')
    assert.equal(res.body.data.user.email, 'admin@test.io')
    assert.ok(res.headers['set-cookie']?.some((line) => line.startsWith('chatbot_session=') && /HttpOnly/i.test(line)))

    assert.equal((await api().get('/v1/auth/me').set(as(ctx.sessionToken(res)))).status, 200, 'this browser stays signed in')
    assert.equal((await api().get('/v1/auth/me').set(as(otherDevice))).status, 401, 'the other device is signed out')

    assert.equal((await login(OLD)).status, 401)
    assert.equal((await login(NEW)).status, 200)
  })

  test('a wrong current password, the same password and a weak one are refused and change nothing', async () => {
    const wrong = await change({ currentPassword: 'Nope@12345', newPassword: NEW })
    assert.equal(wrong.status, 400, 'a 400, so the dashboard does not sign the user out')
    assert.equal(wrong.body.message, 'Your current password is not correct.')

    const same = await change({ currentPassword: OLD, newPassword: OLD })
    assert.equal(same.status, 400)
    assert.equal(same.body.message, 'Choose a new password that is different from the current one.')

    for (const newPassword of ['short', 'alllowercase1!', 'NoSpecial123']) {
      assert.equal((await change({ currentPassword: OLD, newPassword })).status, 400, newPassword)
    }
    assert.equal((await change({ currentPassword: OLD })).status, 400)
    assert.equal((await change({ currentPassword: { $ne: null }, newPassword: NEW })).status, 400)

    assert.equal((await login(OLD)).status, 200, 'the old password still works')
    assert.equal((await api().get('/v1/auth/me').set(as(fx.tokens.admin))).status, 200, 'and the session is untouched')
  })

  test('refuses a missing or different confirmation and changes nothing', async () => {
    const missing = await api().post('/v1/profile/change-password').set(as(fx.tokens.admin)).send({ currentPassword: OLD, newPassword: NEW })
    assert.equal(missing.status, 400)
    const different = await change({ currentPassword: OLD, newPassword: NEW, confirmPassword: NEW + 'x' })
    assert.equal(different.status, 400)
    assert.equal((await login(OLD)).status, 200)
  })

  test('needs a signed-in user', async () => {
    assert.equal((await api().post('/v1/profile/change-password').send({ currentPassword: OLD, newPassword: NEW })).status, 401)
    assert.equal((await change({ currentPassword: OLD, newPassword: NEW }, fx.tokens.publicUser)).status, 403)
  })
})
