// Tests for the cross-site sign-in fallback: when env.tokenInBody is on (TOKEN_IN_BODY=true, or COOKIE_SAMESITE=none), the login reply also
// carries the token so a browser that blocks the third-party cookie can send it as "Authorization: Bearer"; when it is off the token is
// never in the JSON (the httpOnly cookie only). Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let env
let realValue

before(async () => {
  ctx = await startTestServer()
  env = (await ctx.load('config/env.js')).env
  realValue = env.tokenInBody
})
after(async () => {
  env.tokenInBody = realValue
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})

const api = () => request(ctx.baseUrl)
const login = () => api().post('/v1/auth/admin/login').send({ email: fx.users.admin.email, password: 'Test@12345' })

describe('token in the login reply', () => {
  test('off: the JSON carries the user only, never the token', async () => {
    env.tokenInBody = false
    const res = await login()
    assert.equal(res.status, 200, res.body.message)
    assert.ok(res.body.data.user)
    assert.equal(res.body.data.token, undefined)
    assert.match(String(res.headers['set-cookie']), /chatbot_session=/)
  })

  test('on: the token is also returned and works as a Bearer token without the cookie', async () => {
    env.tokenInBody = true
    const res = await login()
    assert.equal(res.status, 200, res.body.message)
    assert.equal(typeof res.body.data.token, 'string')
    const me = await api().get('/v1/auth/me').set({ Authorization: `Bearer ${res.body.data.token}` })
    assert.equal(me.status, 200)
    assert.equal(me.body.data.user.email, fx.users.admin.email)
  })

  test('a Bearer token is not subject to the cookie CSRF check, and a wrong one is refused', async () => {
    env.tokenInBody = true
    const res = await login()
    const ok = await api().post('/v1/auth/logout').set({ Authorization: `Bearer ${res.body.data.token}` })
    assert.equal(ok.status, 200)
    const bad = await api().get('/v1/auth/me').set({ Authorization: 'Bearer not-a-token' })
    assert.equal(bad.status, 401)
  })
})
