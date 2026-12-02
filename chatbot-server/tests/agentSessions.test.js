// Tests for the agent record and the separately managed agent sessions: the stored fields, a unique email, the pending account with no
// password, and a session row per agent sign-in that sign-out, deactivation, a password change and the admin can end. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let AgentSession
let AuditLog

before(async () => {
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  AgentSession = (await ctx.load('models/agentSession.model.js')).default
  AuditLog = (await ctx.load('models/auditLog.model.js')).default
  await AgentSession.syncIndexes()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await AgentSession.deleteMany({})
})

const api = () => request(ctx.baseUrl)
const PASSWORD = 'Test@12345'
const as = (token) => ({ Authorization: `Bearer ${token}` })
const asAdmin = () => as(fx.tokens.admin)
const sessionsOf = (id) => api().get(`/v1/team/agents/${id}/sessions`).set(asAdmin())
const revokeAllOf = (id) => api().post(`/v1/team/agents/${id}/sessions/revoke`).set(asAdmin())

/** Signs in the way the browser does and returns { res, token } with the token read from the httpOnly cookie. */
const login = async (email = 'a@test.io', headers = {}) => {
  const res = await api().post('/v1/auth/admin/login').set(headers).send({ email, password: PASSWORD })
  const cookie = (res.headers['set-cookie'] ?? []).find((value) => value.startsWith('chatbot_session='))
  return { res, token: cookie?.split(';')[0].slice('chatbot_session='.length) }
}
const me = (token) => api().get('/v1/auth/me').set(as(token))

describe('the agent record', () => {
  test('keeps name, email, country code, mobile number, conversation limit, status and the dates; a pending agent has no password', async () => {
    const res = await api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Nisha Rao', email: 'Nisha@Test.io', countryCallingCode: '+91', mobileNumber: '98765 43210' })
    assert.equal(res.status, 201, res.body.message)
    const stored = await User.findOne({ email: 'nisha@test.io' }).select('+password +inviteTokenHash +inviteExpiresAt')
    assert.equal(stored.name, 'Nisha Rao')
    assert.equal(stored.email, 'nisha@test.io', 'the email is stored lower-case')
    assert.equal(stored.countryCallingCode, '+91')
    assert.equal(stored.mobileNumber, '9876543210')
    assert.equal(stored.maxActiveConversations, null, 'no own conversation limit: the workspace limit applies')
    assert.equal(stored.status, 'pending_verification')
    assert.equal(stored.password, undefined)
    assert.ok(stored.createdAt && stored.updatedAt)
    assert.equal(stored.lastLoginAt, undefined, 'never signed in yet')
    assert.match(stored.inviteTokenHash, /^[0-9a-f]{64}$/)
    assert.ok(stored.inviteExpiresAt > new Date())
  })

  test('the conversation limit is stored and checked against its range', async () => {
    const ok = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Limit Lee', email: 'lee@test.io', countryCallingCode: '+91', mobileNumber: '9876500055', maxActiveConversations: 7 })
    assert.equal(ok.status, 201, ok.body.message)
    assert.equal((await User.findOne({ email: 'lee@test.io' })).maxActiveConversations, 7)
    const bad = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Too Many', email: 'many@test.io', countryCallingCode: '+91', mobileNumber: '9876500066', maxActiveConversations: 100000 })
    assert.equal(bad.status, 400)
    assert.equal(await User.countDocuments({ email: 'many@test.io' }), 0)
  })

  test('the database itself refuses a second account with the same email, in any letter case', async () => {
    await assert.rejects(User.create({ name: 'Dup', email: 'A@TEST.IO', password: PASSWORD, role: 'agent' }), (err) => err.code === 11000)
  })

  test('a sign-in sets lastLoginAt and a later change moves updatedAt', async () => {
    const before = await User.findById(fx.users.agentA._id)
    assert.equal(before.lastLoginAt, undefined)
    assert.equal((await login()).res.status, 200)
    const after = await User.findById(fx.users.agentA._id)
    assert.ok(after.lastLoginAt instanceof Date)
    assert.ok(after.updatedAt >= before.updatedAt)
  })

  test('the stored password is a bcrypt hash, never the typed password', async () => {
    const agent = await User.findById(fx.users.agentA._id).select('+password')
    assert.match(agent.password, /^\$2[aby]\$\d\d\$/)
    assert.notEqual(agent.password, PASSWORD)
  })
})

describe('a session per agent sign-in', () => {
  test('signing in as an agent stores one session with the browser, the address and the expiry; the token carries its id', async () => {
    const { res, token } = await login('a@test.io', { 'User-Agent': 'QA-Browser/1.0' })
    assert.equal(res.status, 200)
    const rows = await AgentSession.find({ user: fx.users.agentA._id })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].userAgent, 'QA-Browser/1.0')
    assert.ok(rows[0].ip)
    assert.equal(rows[0].revokedAt, null)
    assert.ok(rows[0].expiresAt > new Date(Date.now() + 6 * 24 * 60 * 60 * 1000), 'lasts as long as the token (7 days)')
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
    assert.equal(payload.sid, rows[0].sessionId)
    assert.notEqual(rows[0].sessionId, token, 'the token itself is never stored')
    assert.equal((await me(token)).status, 200)
  })

  test('an admin sign-in makes no session row and keeps working as before', async () => {
    const { res, token } = await login('admin@test.io')
    assert.equal(res.status, 200)
    assert.equal(await AgentSession.countDocuments({}), 0)
    assert.equal((await me(token)).status, 200)
  })

  test('a token made before sessions existed (no sid) still works until it expires', async () => {
    assert.equal((await me(fx.tokens.agentA)).status, 200)
  })

  test('signing out ends the session: the same token is refused afterwards, even if it was copied', async () => {
    const { token } = await login()
    assert.equal((await api().post('/v1/auth/logout').set(as(token))).status, 200)
    assert.equal((await me(token)).status, 401)
    const row = await AgentSession.findOne({ user: fx.users.agentA._id })
    assert.ok(row.revokedAt instanceof Date)
    assert.equal(row.revokedReason, 'logout')
  })

  test('signing out one browser leaves the agent signed in on another', async () => {
    const first = await login()
    const second = await login()
    await api().post('/v1/auth/logout').set(as(first.token))
    assert.equal((await me(first.token)).status, 401)
    assert.equal((await me(second.token)).status, 200)
  })

  test('a session that has expired, or never existed, stops the token', async () => {
    const { token } = await login()
    await AgentSession.updateMany({}, { expiresAt: new Date(Date.now() - 1000) })
    assert.equal((await me(token)).status, 401)

    const second = await login()
    await AgentSession.deleteMany({})
    assert.equal((await me(second.token)).status, 401)
  })

  test("another agent's session id cannot be used with your own token", async () => {
    const { token } = await login('a@test.io')
    const other = await login('b@test.io')
    const sidOf = (value) => JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString()).sid
    const { default: jwt } = await import('jsonwebtoken')
    const { env } = await ctx.load('config/env.js')
    const forged = jwt.sign({ id: fx.users.agentA.id, sid: sidOf(other.token) }, env.jwtSecret, { expiresIn: '1h' })
    assert.equal((await me(forged)).status, 401, 'the session belongs to agent B')
    assert.equal((await me(token)).status, 200)
  })
})

describe('the admin manages the sessions of an agent', () => {
  test('lists the live sessions without any secret, newest first', async () => {
    await login('a@test.io', { 'User-Agent': 'First/1' })
    await login('a@test.io', { 'User-Agent': 'Second/2' })
    await login('b@test.io')
    const res = await sessionsOf(fx.users.agentA.id)
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.length, 2, "only this agent's sessions")
    assert.deepEqual(res.body.data.map((item) => item.userAgent), ['Second/2', 'First/1'])
    for (const item of res.body.data) {
      assert.ok(item.id && item.createdAt && item.lastSeenAt && item.expiresAt)
      assert.equal(item.sessionId, undefined)
      assert.equal(item.user, undefined)
    }
  })

  test('ended and expired sessions are not listed', async () => {
    const first = await login()
    await login()
    await api().post('/v1/auth/logout').set(as(first.token))
    assert.equal((await sessionsOf(fx.users.agentA.id)).body.data.length, 1)
    await AgentSession.updateMany({}, { expiresAt: new Date(Date.now() - 1000) })
    assert.equal((await sessionsOf(fx.users.agentA.id)).body.data.length, 0)
  })

  test('ending all sessions stops every token of that agent only, and the agent can sign in again', async () => {
    const one = await login('a@test.io')
    const two = await login('a@test.io')
    const other = await login('b@test.io')
    const res = await revokeAllOf(fx.users.agentA.id)
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.revoked, 2)
    assert.equal((await me(one.token)).status, 401)
    assert.equal((await me(two.token)).status, 401)
    assert.equal((await me(other.token)).status, 200, 'agent B is not touched')
    assert.equal((await sessionsOf(fx.users.agentA.id)).body.data.length, 0)

    const again = await login('a@test.io')
    assert.equal(again.res.status, 200, 'the account itself is still active')
    assert.equal((await me(again.token)).status, 200)
    const entry = await AuditLog.findOne({ action: 'agent.sessions_revoked' })
    assert.equal(entry.meta.revoked, 2)
  })

  test('only an admin may do it; an agent gets 403 and a visitor 401, and nothing is ended', async () => {
    const { token } = await login('a@test.io')
    const own = fx.users.agentA.id
    assert.equal((await api().get(`/v1/team/agents/${own}/sessions`).set(as(token))).status, 403)
    assert.equal((await api().post(`/v1/team/agents/${own}/sessions/revoke`).set(as(token))).status, 403)
    assert.equal((await api().get(`/v1/team/agents/${own}/sessions`)).status, 401)
    assert.equal((await me(token)).status, 200)
  })

  test('an unknown id is 404, a malformed id 400, and an admin account is never an agent', async () => {
    assert.equal((await sessionsOf('64b000000000000000000000')).status, 404)
    assert.equal((await sessionsOf('not-an-id')).status, 400)
    assert.equal((await revokeAllOf(fx.users.admin.id)).status, 404)
  })
})

describe('other events end the sessions too', () => {
  test('deactivating an agent ends every session at once', async () => {
    const { token } = await login()
    const res = await api().post(`/v1/team/agents/${fx.users.agentA.id}/deactivate`).set(asAdmin())
    assert.equal(res.status, 200, res.body.message)
    assert.equal((await me(token)).status, 401)
    const row = await AgentSession.findOne({ user: fx.users.agentA._id })
    assert.equal(row.revokedReason, 'deactivated')
  })

  test('changing the password ends the other sessions and keeps the one that changed it', async () => {
    const here = await login()
    const elsewhere = await login()
    const res = await api().post('/v1/profile/change-password').set(as(here.token)).send({ currentPassword: PASSWORD, newPassword: 'Newer@12345', confirmPassword: 'Newer@12345' })
    assert.equal(res.status, 200, res.body.message)
    const cookie = res.headers['set-cookie'].find((value) => value.startsWith('chatbot_session='))
    const fresh = cookie.split(';')[0].slice('chatbot_session='.length)
    assert.equal((await me(here.token)).status, 401)
    assert.equal((await me(elsewhere.token)).status, 401)
    assert.equal((await me(fresh)).status, 200, 'this browser stays signed in with a new session')
    assert.equal(await AgentSession.countDocuments({ user: fx.users.agentA._id, revokedAt: null }), 1)
  })

  test('an admin cannot set an agent password: the request is refused and the agent session is left alone', async () => {
    const { token } = await login()
    const res = await api().patch(`/v1/team/agents/${fx.users.agentA.id}`).set(asAdmin()).send({ password: 'Admin@Set123', confirm: 'Admin@Set123' })
    assert.equal(res.status, 400, res.body.message)
    assert.equal((await me(token)).status, 200)
  })
})
