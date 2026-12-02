// Tests for the agent access token (short life, checked on every request, refused for inactive agents and wrong roles) and the refresh token
// (7 days, only its hash stored, httpOnly cookie, rotated on every use, refused when expired, revoked, reused or when the agent is inactive).
// Run with `npm test`.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let AgentSession
let env

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  process.env.RATE_LIMIT_REFRESH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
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
const rawCookie = (res, name) => [res.headers['set-cookie'] ?? []].flat().find((cookie) => cookie.startsWith(`${name}=`)) ?? ''
const agentLogin = (email = 'a@test.io') => api().post('/v1/auth/agent/login').send({ email, password: PASSWORD })
// What our own page sends with a cookie request (the CSRF guard needs it).
const fromPage = (req) => req.set({ 'X-Requested-With': 'XMLHttpRequest', Origin: env.clientUrls[0] })
const refreshWithCookie = (refresh) => fromPage(api().post('/v1/auth/refresh')).set('Cookie', `chatbot_refresh=${encodeURIComponent(refresh)}`).send({})
const refreshWithBody = (refreshToken) => api().post('/v1/auth/refresh').send({ refreshToken })
const me = (token) => api().get('/v1/auth/me').set(bearer(token))
// Signs in and returns the two tokens.
const signIn = async (email) => {
  const res = await agentLogin(email)
  assert.equal(res.status, 200, res.body.message)
  return { res, access: cookieOf(res, 'chatbot_session'), refresh: cookieOf(res, 'chatbot_refresh') }
}

describe('9. access token', () => {
  test('an agent token lives 10 to 15 minutes, and names the user and the session', async () => {
    const { access } = await signIn()
    const payload = jwt.verify(access, process.env.JWT_SECRET)
    const life = payload.exp - payload.iat
    assert.ok(life >= 10 * 60 && life <= 15 * 60, `${life} seconds`)
    assert.equal(payload.id, fx.users.agentA.id)
    assert.ok(payload.sid)
  })

  test('the login reply tells the app when the token expires, and does not carry the token itself', async () => {
    const { res, access } = await signIn()
    assert.equal(res.body.data.accessExpiresAt, jwt.decode(access).exp * 1000)
    assert.equal(res.body.data.token, undefined)
    assert.equal(res.body.data.refreshToken, undefined)
  })

  test('a valid token is accepted on a protected route; none, garbage, a wrong signature and a tampered one are refused', async () => {
    const { access } = await signIn()
    assert.equal((await me(access)).status, 200)
    assert.equal((await api().get('/v1/auth/me')).status, 401)
    assert.equal((await me('garbage')).status, 401)
    const forged = jwt.sign({ id: fx.users.agentA.id }, 'a-different-secret-that-is-long-enough-123', { expiresIn: '5m' })
    assert.equal((await me(forged)).status, 401)
    const [head, body, signature] = access.split('.')
    const other = Buffer.from(JSON.stringify({ ...jwt.decode(access), id: fx.users.admin.id })).toString('base64url')
    assert.equal((await me(`${head}.${other}.${signature}`)).status, 401, 'a changed payload breaks the signature')
    assert.equal((await me(`${head}.${body}.`)).status, 401)
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${body}.`
    assert.equal((await me(none)).status, 401, 'alg none is refused')
  })

  test('an expired token gets 401 with a message that says the session expired', async () => {
    const expired = jwt.sign({ id: fx.users.agentA.id }, process.env.JWT_SECRET, { expiresIn: -10 })
    const res = await me(expired)
    assert.equal(res.status, 401)
    assert.match(res.body.message, /expired/i)
  })

  test('an inactive agent token is refused, even while the token itself is still valid', async () => {
    const { access } = await signIn()
    await User.updateOne({ _id: fx.users.agentA._id }, { status: 'inactive' })
    assert.equal((await me(access)).status, 401)
  })

  test('a pending agent (no password yet) has no way to hold a working token', async () => {
    await User.updateOne({ _id: fx.users.agentA._id }, { status: 'pending_verification' })
    const token = jwt.sign({ id: fx.users.agentA.id }, process.env.JWT_SECRET, { expiresIn: '5m' })
    assert.equal((await me(token)).status, 401)
  })

  test('an agent reaches the agent APIs only; admin APIs answer 403, and the admin keeps them', async () => {
    const { access } = await signIn()
    assert.equal((await api().get('/v1/conversations/list').set(bearer(access))).status, 200, 'the inbox is an agent API')
    for (const [method, path] of [['get', '/v1/team/agents'], ['post', '/v1/team/agents'], ['get', `/v1/team/agents/${fx.users.agentA.id}/sessions`]]) {
      const res = await api()[method](path).set(bearer(access)).send({ name: 'X Y', email: 'x@test.io' })
      assert.equal(res.status, 403, `${method} ${path}`)
    }
    assert.equal((await api().get('/v1/team/agents').set(bearer(fx.tokens.admin))).status, 200)
  })

  test('an admin keeps the long-lived token and gets no refresh token', async () => {
    const res = await api().post('/v1/auth/admin/login').send({ email: 'admin@test.io', password: PASSWORD })
    assert.equal(res.status, 200)
    assert.ok(jwt.decode(cookieOf(res, 'chatbot_session')).exp - jwt.decode(cookieOf(res, 'chatbot_session')).iat > 24 * 60 * 60)
    assert.equal(cookieOf(res, 'chatbot_refresh'), '')
  })
})

describe('10. refresh token: issuing and storing', () => {
  test('is a random token in an httpOnly cookie that only goes to /v1/auth, valid for 7 days', async () => {
    const { res, refresh } = await signIn()
    const line = rawCookie(res, 'chatbot_refresh')
    assert.match(line, /HttpOnly/i)
    assert.match(line, /Path=\/v1\/auth/i)
    assert.match(line, /Max-Age=604800/i, '7 days')
    assert.ok(refresh.length >= 40)
    assert.equal(JSON.stringify(res.body).includes(refresh), false, 'never in the JSON while cookies work')
  })

  test('only its SHA-256 hash is stored, never the token, and the session lasts 7 days', async () => {
    const { refresh } = await signIn()
    const row = await AgentSession.findOne({ user: fx.users.agentA._id }).select('+refreshHash')
    assert.equal(row.refreshHash, crypto.createHash('sha256').update(refresh).digest('hex'))
    assert.notEqual(row.refreshHash, refresh)
    assert.ok(row.expiresAt > new Date(Date.now() + 6.9 * 24 * 60 * 60 * 1000) && row.expiresAt < new Date(Date.now() + 7.1 * 24 * 60 * 60 * 1000))
    assert.equal(JSON.stringify(row.toObject()).includes(refresh), false)
  })

  test('with TOKEN_IN_BODY on (web app on another site) the tokens are also in the reply', async () => {
    env.tokenInBody = true
    const res = await agentLogin()
    assert.equal(typeof res.body.data.token, 'string')
    assert.equal(res.body.data.refreshToken, cookieOf(res, 'chatbot_refresh'))
    const renewed = await refreshWithBody(res.body.data.refreshToken)
    assert.equal(renewed.status, 200, renewed.body.message)
    assert.equal(typeof renewed.body.data.token, 'string')
    assert.notEqual(renewed.body.data.refreshToken, res.body.data.refreshToken)
  })
})

describe('10. refresh token: renewing and rotation', () => {
  test('a valid refresh token gives a new working access token and a new refresh token', async () => {
    const { access, refresh } = await signIn()
    const res = await refreshWithCookie(refresh)
    assert.equal(res.status, 200, res.body.message)
    const newAccess = cookieOf(res, 'chatbot_session')
    const newRefresh = cookieOf(res, 'chatbot_refresh')
    assert.ok(newAccess && newRefresh)
    assert.notEqual(newRefresh, refresh)
    assert.equal(res.body.data.user.email, 'a@test.io')
    assert.equal(res.body.data.accessExpiresAt, jwt.decode(newAccess).exp * 1000)
    assert.equal((await me(newAccess)).status, 200)
    assert.equal(jwt.decode(newAccess).sid, jwt.decode(access).sid, 'same session')
    assert.equal(await AgentSession.countDocuments({ user: fx.users.agentA._id }), 1, 'rotation does not create a second session')
  })

  test('the old refresh token is invalid after rotation, and the new one keeps working (a chain of renewals)', async () => {
    const first = await signIn()
    const second = await refreshWithCookie(first.refresh)
    assert.equal((await refreshWithCookie(first.refresh)).status, 401, 'the old token is dead')
    let current = cookieOf(second, 'chatbot_refresh')
    for (let round = 0; round < 3; round += 1) {
      const next = await refreshWithCookie(current)
      assert.equal(next.status, 200, `round ${round + 1}`)
      current = cookieOf(next, 'chatbot_refresh')
    }
  })

  test('the stored hash changes at each renewal and the 7 days start again', async () => {
    const { refresh } = await signIn()
    const before = await AgentSession.findOne({ user: fx.users.agentA._id }).select('+refreshHash')
    await AgentSession.updateOne({ _id: before._id }, { expiresAt: new Date(Date.now() + 60 * 1000) })
    await refreshWithCookie(refresh)
    const after = await AgentSession.findOne({ user: fx.users.agentA._id }).select('+refreshHash +previousRefreshHash')
    assert.notEqual(after.refreshHash, before.refreshHash)
    assert.equal(after.previousRefreshHash, before.refreshHash)
    assert.ok(after.expiresAt > new Date(Date.now() + 6.9 * 24 * 60 * 60 * 1000))
  })

  test('two renewals at the same moment with one token: exactly one succeeds', async () => {
    const { refresh } = await signIn()
    const [one, two] = await Promise.all([refreshWithCookie(refresh), refreshWithCookie(refresh)])
    assert.deepEqual([one.status, two.status].sort(), [200, 401])
  })

  test('using an old token again much later means it was copied: that refused attempt ends the whole session, new tokens included', async () => {
    const { access, refresh } = await signIn()
    const renewed = await refreshWithCookie(refresh)
    await AgentSession.updateOne({ user: fx.users.agentA._id }, { rotatedAt: new Date(Date.now() - 60 * 1000) })
    assert.equal((await refreshWithCookie(refresh)).status, 401)
    assert.equal((await me(access)).status, 401, 'the session is over')
    assert.equal((await refreshWithCookie(cookieOf(renewed, 'chatbot_refresh'))).status, 401, 'so is the new refresh token')
    const row = await AgentSession.findOne({ user: fx.users.agentA._id })
    assert.equal(row.revokedReason, 'refresh_reuse')
    const AuditLog = (await ctx.load('models/auditLog.model.js')).default
    assert.ok(await AuditLog.findOne({ action: 'auth.refresh_reuse' }))
  })

  test('a quick second use of an old token (two tabs) is refused without ending the session', async () => {
    const { refresh } = await signIn()
    const renewed = await refreshWithCookie(refresh)
    assert.equal((await refreshWithCookie(refresh)).status, 401)
    assert.equal((await refreshWithCookie(cookieOf(renewed, 'chatbot_refresh'))).status, 200, 'the new token still works')
  })
})

describe('10. refresh token: what is refused', () => {
  const refused = (res) => {
    assert.equal(res.status, 401)
    assert.equal(res.body.data, null)
    assert.match(String(res.headers['set-cookie']), /chatbot_refresh=;/, 'the browser is told to drop the cookie')
    assert.equal(cookieOf(res, 'chatbot_session'), '')
  }

  test('no token, an empty one, garbage and a very long one all get the same 401', async () => {
    const answers = []
    for (const value of [undefined, '', 'garbage', 'x'.repeat(5000), crypto.randomBytes(48).toString('base64url')]) {
      const res = await refreshWithBody(value)
      if (value && value.length > 200) assert.equal(res.status, 400, 'oversized input is rejected before it is looked up')
      else {
        refused(res)
        answers.push(res.body.message)
      }
    }
    assert.equal(new Set(answers).size, 1, 'nothing tells the cases apart')
    refused(await fromPage(api().post('/v1/auth/refresh')).send({}))
  })

  test('an expired refresh token is refused', async () => {
    const { refresh } = await signIn()
    await AgentSession.updateOne({ user: fx.users.agentA._id }, { expiresAt: new Date(Date.now() - 1000) })
    refused(await refreshWithCookie(refresh))
  })

  test('a refresh token after sign-out is refused, and sign-out clears both cookies', async () => {
    const { access, refresh } = await signIn()
    const out = await api().post('/v1/auth/logout').set(bearer(access))
    assert.equal(out.status, 200)
    assert.match(String([out.headers['set-cookie']].flat()), /chatbot_refresh=;/)
    refused(await refreshWithCookie(refresh))
  })

  test('a refresh token after the admin ended the sessions is refused', async () => {
    const { refresh } = await signIn()
    const ended = await api().post(`/v1/team/agents/${fx.users.agentA.id}/sessions/revoke`).set(bearer(fx.tokens.admin))
    assert.equal(ended.status, 200)
    refused(await refreshWithCookie(refresh))
  })

  test('an inactive agent cannot get a new access token, and the session is ended', async () => {
    const { access, refresh } = await signIn()
    await User.updateOne({ _id: fx.users.agentA._id }, { status: 'inactive' })
    refused(await refreshWithCookie(refresh))
    assert.equal((await AgentSession.findOne({ user: fx.users.agentA._id })).revokedReason, 'account_inactive')
    await User.updateOne({ _id: fx.users.agentA._id }, { status: 'active' })
    assert.equal((await me(access)).status, 401, 'even if the agent is reactivated, the old session stays ended')
    refused(await refreshWithCookie(refresh))
  })

  test('deactivating the agent through the admin API ends the refresh token too', async () => {
    const { refresh } = await signIn()
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentA.id}/deactivate`).set(bearer(fx.tokens.admin))).status, 200)
    refused(await refreshWithCookie(refresh))
  })

  test('a password change ends the other sessions: their refresh tokens stop working', async () => {
    const other = await signIn()
    const { access } = await signIn()
    const changed = await api().post('/v1/profile/change-password').set(bearer(access)).send({ currentPassword: PASSWORD, newPassword: 'N3w@Passw0rd!x', confirmPassword: 'N3w@Passw0rd!x' })
    assert.equal(changed.status, 200, changed.body.message)
    refused(await refreshWithCookie(other.refresh))
    const fresh = cookieOf(changed, 'chatbot_refresh')
    assert.ok(fresh, 'this browser gets a new session with its own refresh token')
    assert.equal((await refreshWithCookie(fresh)).status, 200)
  })

  test("one agent's refresh token cannot renew another agent's session, and an admin has none to use", async () => {
    const a = await signIn('a@test.io')
    const b = await signIn('b@test.io')
    const renewed = await refreshWithCookie(a.refresh)
    assert.equal(jwt.decode(cookieOf(renewed, 'chatbot_session')).id, fx.users.agentA.id)
    assert.equal(jwt.decode(cookieOf(await refreshWithCookie(b.refresh), 'chatbot_session')).id, fx.users.agentB.id)
    const adminToken = jwt.sign({ id: fx.users.admin.id }, process.env.JWT_SECRET, { expiresIn: '5m' })
    refused(await refreshWithBody(adminToken))
  })

  test('a refresh that relies on the cookie must come from our own page (CSRF); one that sends the token itself does not need to', async () => {
    const { refresh } = await signIn()
    const forged = await api().post('/v1/auth/refresh').set('Cookie', `chatbot_refresh=${encodeURIComponent(refresh)}`).send({})
    assert.equal(forged.status, 403)
    const foreign = await api().post('/v1/auth/refresh').set({ 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://evil.example', Cookie: `chatbot_refresh=${encodeURIComponent(refresh)}` }).send({})
    assert.equal(foreign.status, 403)
    assert.equal((await AgentSession.findOne({ user: fx.users.agentA._id }).select('+refreshHash')).refreshHash, crypto.createHash('sha256').update(refresh).digest('hex'), 'the token was not used up by the blocked requests')
    assert.equal((await refreshWithBody(refresh)).status, 200)
  })
})
