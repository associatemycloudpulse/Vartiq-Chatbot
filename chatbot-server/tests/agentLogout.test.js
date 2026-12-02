// Tests for agent logout and session management end to end: login, token refresh and logout work together; logout ends the session and the
// refresh token, clears both cookies, and the signed-out agent reaches no protected API; each device is its own session; the admin can end them.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { io as connect } from 'socket.io-client'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let AgentSession
let env

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  process.env.RATE_LIMIT_REFRESH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  AgentSession = (await ctx.load('models/agentSession.model.js')).default
  env = (await ctx.load('config/env.js')).env
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  env.tokenInBody = false
})

const PASSWORD = 'Test@12345'
const api = () => request(ctx.baseUrl)
const bearer = (token) => ({ Authorization: `Bearer ${token}` })
const cookieOf = (res, name) => {
  const line = [res.headers['set-cookie'] ?? []].flat().find((cookie) => cookie.startsWith(`${name}=`))
  return line ? decodeURIComponent(line.split(';')[0].slice(name.length + 1)) : ''
}
const fromPage = (req) => req.set({ 'X-Requested-With': 'XMLHttpRequest', Origin: env.clientUrls[0] })
const signIn = async (email = 'a@test.io') => {
  const res = await api().post('/v1/auth/agent/login').send({ email, password: PASSWORD })
  assert.equal(res.status, 200, res.body.message)
  return { access: cookieOf(res, 'chatbot_session'), refresh: cookieOf(res, 'chatbot_refresh') }
}
const refresh = (token) => fromPage(api().post('/v1/auth/refresh')).set('Cookie', `chatbot_refresh=${encodeURIComponent(token)}`).send({})
const me = (token) => api().get('/v1/auth/me').set(bearer(token))
const logout = (token) => api().post('/v1/auth/logout').set(bearer(token))
// Protected agent APIs a signed-out agent must not reach.
const PROTECTED = ['/v1/auth/me', '/v1/conversations/list', '/v1/profile']

describe('login, refresh and logout together', () => {
  test('sign in, renew twice, then sign out: every step works and afterwards nothing does', async () => {
    const first = await signIn()
    assert.equal((await me(first.access)).status, 200)
    const second = await refresh(first.refresh)
    assert.equal(second.status, 200)
    const third = await refresh(cookieOf(second, 'chatbot_refresh'))
    assert.equal(third.status, 200)
    const access = cookieOf(third, 'chatbot_session')
    const latestRefresh = cookieOf(third, 'chatbot_refresh')
    assert.equal((await me(access)).status, 200)

    const out = await logout(access)
    assert.equal(out.status, 200)
    for (const path of PROTECTED) assert.equal((await api().get(path).set(bearer(access))).status, 401, `${path} after logout`)
    assert.equal((await refresh(latestRefresh)).status, 401, 'the refresh token is dead')
    assert.equal((await refresh(first.refresh)).status, 401)
  })
})

describe('logout', () => {
  test('ends the session in the database (kept as revoked, reason logout) and clears both cookies', async () => {
    const { access } = await signIn()
    const res = await logout(access)
    assert.equal(res.status, 200)
    const cookies = [res.headers['set-cookie']].flat().join('\n')
    assert.match(cookies, /chatbot_session=;/)
    assert.match(cookies, /chatbot_refresh=;.*Path=\/v1\/auth/i)
    const row = await AgentSession.findOne({ user: fx.users.agentA._id })
    assert.ok(row.revokedAt)
    assert.equal(row.revokedReason, 'logout')
  })

  test('needs a signed-in agent: without a token it is 401 and changes nothing', async () => {
    const { access } = await signIn()
    assert.equal((await api().post('/v1/auth/logout')).status, 401)
    assert.equal((await me(access)).status, 200)
  })

  test('signing out twice is harmless: the second time the token is already refused', async () => {
    const { access } = await signIn()
    assert.equal((await logout(access)).status, 200)
    assert.equal((await logout(access)).status, 401)
  })

  test('over the cookie it also works, and the cookie token is refused afterwards', async () => {
    const { access } = await signIn()
    const res = await fromPage(api().post('/v1/auth/logout')).set('Cookie', `chatbot_session=${encodeURIComponent(access)}`).send({})
    assert.equal(res.status, 200)
    assert.equal((await me(access)).status, 401)
  })
})

describe('several devices', () => {
  test('each sign-in is its own session; signing out one device leaves the other signed in and renewable', async () => {
    const phone = await signIn()
    const laptop = await signIn()
    assert.equal(await AgentSession.countDocuments({ user: fx.users.agentA._id, revokedAt: null }), 2)
    assert.equal((await logout(phone.access)).status, 200)
    assert.equal((await me(phone.access)).status, 401)
    assert.equal((await refresh(phone.refresh)).status, 401)
    assert.equal((await me(laptop.access)).status, 200)
    assert.equal((await refresh(laptop.refresh)).status, 200)
    assert.equal(await AgentSession.countDocuments({ user: fx.users.agentA._id, revokedAt: null }), 1)
  })

  test("another agent's sessions are not touched", async () => {
    const a = await signIn('a@test.io')
    const b = await signIn('b@test.io')
    await logout(a.access)
    assert.equal((await me(b.access)).status, 200)
    assert.equal((await refresh(b.refresh)).status, 200)
  })
})

describe('the admin ends sessions', () => {
  const revokeAll = () => api().post(`/v1/team/agents/${fx.users.agentA.id}/sessions/revoke`).set(bearer(fx.tokens.admin))

  test('ending all sessions stops every device: access tokens and refresh tokens', async () => {
    const phone = await signIn()
    const laptop = await signIn()
    const res = await revokeAll()
    assert.equal(res.status, 200)
    assert.equal(res.body.data.revoked, 2)
    for (const device of [phone, laptop]) {
      assert.equal((await me(device.access)).status, 401)
      assert.equal((await refresh(device.refresh)).status, 401)
    }
    assert.equal((await api().post('/v1/auth/agent/login').send({ email: 'a@test.io', password: PASSWORD })).status, 200, 'the agent may sign in again')
  })

  test('the admin sees the live sessions of an agent (one per device) and an agent cannot do this', async () => {
    const phone = await signIn()
    await signIn()
    const list = await api().get(`/v1/team/agents/${fx.users.agentA.id}/sessions`).set(bearer(fx.tokens.admin))
    assert.equal(list.body.data.length, 2)
    assert.equal(JSON.stringify(list.body).includes(phone.refresh), false, 'no token or session secret is shown')
    assert.equal((await revokeAllAs(phone.access)).status, 403)
  })

  const revokeAllAs = (token) => api().post(`/v1/team/agents/${fx.users.agentA.id}/sessions/revoke`).set(bearer(token))
})

describe('the live connection (Socket.IO)', () => {
  const open = (token) =>
    new Promise((resolve, reject) => {
      const socket = connect(ctx.baseUrl, { auth: { token }, transports: ['websocket'], reconnection: false })
      socket.once('connect', () => resolve(socket))
      socket.once('connect_error', reject)
    })
  const closed = (socket) => new Promise((resolve) => socket.once('disconnect', resolve))

  test('a signed-out agent cannot open a socket, and an admin ending the sessions closes the open one', async () => {
    const { access } = await signIn()
    const socket = await open(access)
    const gone = closed(socket)
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentA.id}/sessions/revoke`).set(bearer(fx.tokens.admin))).status, 200)
    assert.equal(await gone, 'io server disconnect')
    await assert.rejects(open(access), /unauthorized/i)
  })

  test('after logout the old token no longer opens a socket', async () => {
    const { access } = await signIn()
    await logout(access)
    await assert.rejects(open(access), /unauthorized/i)
  })
})
