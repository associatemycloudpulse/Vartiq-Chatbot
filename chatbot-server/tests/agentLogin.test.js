// Tests for the agent sign-in (POST /v1/auth/agent/login): only an active agent gets in, pending / inactive / other roles are
// refused, wrong credentials all look the same, the token is issued, the last sign-in time is kept, and failed attempts are rate-limited.
// Run with `npm test`.
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let env

before(async () => {
  // The per-IP limit would stop a file that signs in many times from one address; the per-account limit is tested below.
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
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
const agentLogin = (email, password = PASSWORD) => api().post('/v1/auth/agent/login').send({ email, password })
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
// A fresh active agent with its own address: the failed-attempt counter is per address and lives for 15 minutes, so tests must not share one.
const makeAgent = (email) => User.create({ name: 'Test Agent', email, password: PASSWORD, role: 'agent' })

describe('an active agent signs in', () => {
  test('gets the user, a session cookie (httpOnly) holding a signed token, and nothing secret in the reply', async () => {
    const res = await agentLogin('a@test.io')
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.user.email, 'a@test.io')
    assert.equal(res.body.data.user.role, 'agent')
    const cookie = String(res.headers['set-cookie'])
    assert.match(cookie, /chatbot_session=/)
    assert.match(cookie, /HttpOnly/i)
    const token = decodeURIComponent(cookie.match(/chatbot_session=([^;]+)/)[1])
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    assert.equal(payload.id, fx.users.agentA.id)
    assert.ok(payload.exp - payload.iat <= 15 * 60, 'a short-lived access token (the refresh token lasts the week, see agentTokens.test.js)')
    const text = JSON.stringify(res.body)
    assert.equal(text.includes(PASSWORD), false)
    assert.equal(/\$2[aby]\$/.test(text), false, 'no hash')
    assert.equal(res.body.data.token, undefined, 'the token is only in the cookie')
  })

  test('the session works straight away, and the token also works as a Bearer token', async () => {
    const res = await agentLogin('a@test.io')
    const me = await api().get('/v1/auth/me').set({ Authorization: `Bearer ${ctx.sessionToken(res)}` })
    assert.equal(me.status, 200)
    assert.equal(me.body.data.user.email, 'a@test.io')
  })

  test('the email is not case sensitive and spaces around it are ignored', async () => {
    assert.equal((await agentLogin('  A@Test.IO ')).status, 200)
  })

  test('the last sign-in time is saved on success and left alone on a failure', async () => {
    const before = await User.findOne({ email: 'a@test.io' })
    assert.equal(before.lastLoginAt, undefined, 'never signed in yet')
    assert.equal((await agentLogin('a@test.io', 'Wrong@Pass123')).status, 401)
    assert.equal((await User.findOne({ email: 'a@test.io' })).lastLoginAt, undefined, 'a failed attempt does not count as a sign-in')
    const start = Date.now()
    assert.equal((await agentLogin('a@test.io')).status, 200)
    const first = (await User.findOne({ email: 'a@test.io' })).lastLoginAt
    assert.ok(first.getTime() >= start - 1000 && first.getTime() <= Date.now() + 1000)
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal((await agentLogin('a@test.io')).status, 200)
    assert.ok((await User.findOne({ email: 'a@test.io' })).lastLoginAt.getTime() > first.getTime(), 'updated on the next sign-in')
  })
})

describe('accounts that must not get in', () => {
  const invite = async (email = 'pending@test.io') => {
    const res = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Pending Agent', email })
    assert.equal(res.status, 201, res.body.message)
  }

  test('a pending agent (invited, no password yet) is refused, with the same answer as a wrong password', async () => {
    await invite()
    const pending = await agentLogin('pending@test.io')
    const wrong = await agentLogin('a@test.io', 'Wrong@Pass123')
    assert.equal(pending.status, 401)
    assert.deepEqual(pending.body, wrong.body, 'nothing tells a pending account from a wrong password')
    for (const password of ['', 'undefined', 'null', 'Strong@123']) {
      const res = await agentLogin('pending@test.io', password)
      assert.ok([400, 401].includes(res.status), `"${password}" gave ${res.status}`)
      assert.equal(res.headers['set-cookie'], undefined, 'no session')
    }
    assert.equal((await User.findOne({ email: 'pending@test.io' })).lastLoginAt, undefined)
  })

  test('an inactive agent is refused even with the right password; a wrong password does not reveal the state', async () => {
    const right = await agentLogin('gone@test.io')
    assert.equal(right.status, 403)
    assert.equal(right.body.message, 'Your account is inactive. Contact your administrator.')
    assert.equal(right.headers['set-cookie'], undefined, 'no session')
    const wrong = await agentLogin('gone@test.io', 'Wrong@Pass123')
    assert.equal(wrong.status, 401)
    assert.equal((await User.findOne({ email: 'gone@test.io' })).lastLoginAt, undefined)
  })

  test('an agent who is deactivated after signing in can no longer sign in', async () => {
    const agent = await makeAgent('leaver@test.io')
    assert.equal((await agentLogin('leaver@test.io')).status, 200)
    assert.equal((await api().post(`/v1/team/agents/${agent.id}/deactivate`).set(asAdmin())).status, 200)
    assert.equal((await agentLogin('leaver@test.io')).status, 403)
  })

  test('an admin, a demo account or a public user cannot use the agent door', async () => {
    const admin = await agentLogin('admin@test.io')
    assert.equal(admin.status, 403)
    assert.equal(admin.body.message, 'This sign-in is for agent accounts. Admins sign in on the admin page.')
    assert.equal(admin.headers['set-cookie'], undefined, 'no session is started for the wrong role')
    assert.equal((await agentLogin('user@test.io')).status, 403)
  })
})

describe('wrong credentials', () => {
  test('an unknown email and a wrong password give the same answer, which says nothing about which was wrong', async () => {
    const wrong = await agentLogin('a@test.io', 'Wrong@Pass123')
    const unknown = await agentLogin('nobody@test.io', 'Wrong@Pass123')
    assert.equal(wrong.status, 401)
    assert.deepEqual(wrong.body, unknown.body)
    assert.match(wrong.body.message, /incorrect/i)
    assert.doesNotMatch(wrong.body.message, /not found|exist|no account|inactive|pending/i)
    assert.equal(wrong.body.data, null)
  })

  test('missing or malformed fields are refused before any account is looked at', async () => {
    for (const body of [{}, { email: 'a@test.io' }, { password: PASSWORD }, { email: 'not-an-email', password: PASSWORD }, { email: ['a@test.io'], password: PASSWORD }, { email: { $ne: null }, password: PASSWORD }]) {
      const res = await api().post('/v1/auth/agent/login').send(body)
      assert.equal(res.status, 400, JSON.stringify(body))
    }
  })

  test('a wrong password is recorded in the audit trail for an existing account only', async () => {
    const AuditLog = (await ctx.load('models/auditLog.model.js')).default
    await makeAgent('audited@test.io')
    const already = await AuditLog.countDocuments({ action: 'auth.login_failed' })
    await agentLogin('audited@test.io', 'Wrong@Pass123')
    await agentLogin('nobody-audited@test.io', 'Wrong@Pass123')
    const rows = await AuditLog.find({ action: 'auth.login_failed' })
    assert.equal(rows.length - already, 1, 'only the existing account is recorded')
    assert.equal(JSON.stringify(rows).includes('Wrong@Pass123'), false, 'the typed password is never logged')
  })
})

describe('rate limiting', () => {
  test('after 10 failed attempts for one account the next one is refused with 429, even with the right password, whatever the address', async () => {
    await makeAgent('locked@test.io')
    for (let attempt = 0; attempt < 10; attempt += 1) assert.equal((await agentLogin('locked@test.io', 'Wrong@Pass123')).status, 401, `attempt ${attempt + 1}`)
    const blocked = await agentLogin('locked@test.io', 'Wrong@Pass123')
    assert.equal(blocked.status, 429)
    assert.ok(blocked.body.data.retryAfter > 0)
    assert.match(blocked.body.message, /too many/i)
    assert.equal((await agentLogin('locked@test.io')).status, 429, 'the right password does not get through while the account is locked')
    assert.equal((await agentLogin('a@test.io')).status, 200, 'other accounts are not affected')
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'locked@test.io', password: PASSWORD })).status, 429, 'the admin door shares the same account limit')
  })

  test('successful sign-ins are not counted against the limit', async () => {
    await makeAgent('regular@test.io')
    for (let attempt = 0; attempt < 15; attempt += 1) assert.equal((await agentLogin('regular@test.io')).status, 200, `sign-in ${attempt + 1}`)
  })

  test('failed attempts on one account do not lock anyone else out', async () => {
    await makeAgent('victim@test.io')
    for (let attempt = 0; attempt < 10; attempt += 1) await agentLogin('victim@test.io', 'Wrong@Pass123')
    assert.equal((await agentLogin('victim@test.io', 'Wrong@Pass123')).status, 429)
    assert.equal((await agentLogin('a@test.io')).status, 200)
    assert.equal((await agentLogin('gone@test.io', 'Wrong@Pass123')).status, 401)
  })
})
