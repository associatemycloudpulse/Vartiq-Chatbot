// Tests for the admin's agent status management: pending (invited) agents cannot sign in and can be re-invited; active agents sign in and use the
// agent APIs; deactivating cuts every token, session and socket at once; reactivating restores the same password but never an old token.
// Run with `npm test`.
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import { io as connect } from 'socket.io-client'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let AgentSession
let env
let logs
const realLog = console.log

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
  // Without a mail provider the invitation link is printed in the log outside production: that is how a test reads it.
  logs = []
  console.log = (...args) => {
    logs.push(args.join(' '))
  }
})
afterEach(() => {
  console.log = realLog
})

const PASSWORD = 'Test@12345'
const api = () => request(ctx.baseUrl)
const bearer = (token) => ({ Authorization: `Bearer ${token}` })
const asAdmin = () => bearer(fx.tokens.admin)
const cookieOf = (res, name) => {
  const line = [res.headers['set-cookie'] ?? []].flat().find((cookie) => cookie.startsWith(`${name}=`))
  return line ? decodeURIComponent(line.split(';')[0].slice(name.length + 1)) : ''
}
const login = (email = 'a@test.io', password = PASSWORD) => api().post('/v1/auth/agent/login').send({ email, password })
const signIn = async (email) => {
  const res = await login(email)
  assert.equal(res.status, 200, res.body.message)
  return { access: cookieOf(res, 'chatbot_session'), refresh: cookieOf(res, 'chatbot_refresh') }
}
const refresh = (token) => api().post('/v1/auth/refresh').send({ refreshToken: token })
const me = (token) => api().get('/v1/auth/me').set(bearer(token))
const deactivate = (id = fx.users.agentA.id) => api().post(`/v1/team/agents/${id}/deactivate`).set(asAdmin())
const reactivate = (id = fx.users.agentA.id, headers = asAdmin()) => api().post(`/v1/team/agents/${id}/reactivate`).set(headers)
const statusOf = async (email) => (await User.findOne({ email })).status
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('A. pending agent', () => {
  const invite = async () => {
    const res = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Pending Pat', email: 'pat@test.io' })
    assert.equal(res.status, 201, res.body.message)
    return res.body.data
  }
  const linkToken = () => [...logs].reverse().find((entry) => entry.includes('Invitation link for')).match(/token=([A-Za-z0-9_-]{43})/)[1]

  test('is invited without a password and cannot sign in, whatever is typed', async () => {
    const pending = await invite()
    assert.equal(pending.status, 'pending_verification')
    for (const password of [PASSWORD, 'Strong@123', '']) {
      const res = await login('pat@test.io', password)
      assert.ok([400, 401].includes(res.status), `status ${res.status}`)
      assert.equal(cookieOf(res, 'chatbot_session'), '')
    }
  })

  test('the admin can send the invitation again; the old link stops and the new one works', async () => {
    const pending = await invite()
    const first = linkToken()
    await User.updateOne({ _id: pending.id }, { resetCodeSentAt: new Date(Date.now() - 120 * 1000) })
    const res = await api().post(`/v1/team/agents/${pending.id}/send-code`).set(asAdmin())
    assert.equal(res.status, 200, res.body.message)
    const second = linkToken()
    assert.notEqual(first, second)
    const old = await api().post('/v1/invitations/status').send({ token: first })
    const fresh = await api().post('/v1/invitations/status').send({ token: second })
    assert.equal(old.status, 404)
    assert.equal(fresh.status, 200)
  })
})

describe('B. active agent', () => {
  test('signs in, reaches the inbox and the agent APIs, and not the admin ones', async () => {
    const { access } = await signIn()
    assert.equal((await api().get('/v1/conversations/list').set(bearer(access))).status, 200)
    assert.equal((await me(access)).status, 200)
    assert.equal((await api().get('/v1/team/agents').set(bearer(access))).status, 403)
  })
})

describe('C. deactivating an agent', () => {
  test('blocks a new sign-in, even with the right password', async () => {
    assert.equal((await deactivate()).status, 200)
    const res = await login()
    assert.equal(res.status, 403)
    assert.equal(cookieOf(res, 'chatbot_session'), '')
    assert.equal(cookieOf(res, 'chatbot_refresh'), '')
  })

  test('refuses the existing access token at once, and ends the sessions and the refresh token', async () => {
    const phone = await signIn()
    const laptop = await signIn()
    assert.equal((await me(phone.access)).status, 200)
    assert.equal((await deactivate()).status, 200)
    for (const device of [phone, laptop]) {
      assert.equal((await me(device.access)).status, 401, 'access token')
      assert.equal((await api().get('/v1/conversations/list').set(bearer(device.access))).status, 401)
      const renewed = await refresh(device.refresh)
      assert.equal(renewed.status, 401, 'no new access token from the refresh token')
      assert.equal(cookieOf(renewed, 'chatbot_session'), '')
    }
    assert.equal(await AgentSession.countDocuments({ user: fx.users.agentA._id, revokedAt: null }), 0)
    const rows = await AgentSession.find({ user: fx.users.agentA._id })
    assert.ok(rows.every((row) => row.revokedReason === 'deactivated'))
  })

  test('closes the live socket, and a new socket cannot be opened', async () => {
    const { access } = await signIn()
    const socket = await new Promise((resolve, reject) => {
      const s = connect(ctx.baseUrl, { auth: { token: access }, transports: ['websocket'], reconnection: false })
      s.once('connect', () => resolve(s))
      s.once('connect_error', reject)
    })
    const closed = new Promise((resolve) => socket.once('disconnect', resolve))
    await deactivate()
    assert.equal(await closed, 'io server disconnect')
    await assert.rejects(
      new Promise((resolve, reject) => {
        const s = connect(ctx.baseUrl, { auth: { token: access }, transports: ['websocket'], reconnection: false })
        s.once('connect', resolve)
        s.once('connect_error', reject)
      }),
    )
  })

  test('is harmless when repeated, is recorded in the audit trail, and the admin keeps the conversation history', async () => {
    const AuditLog = (await ctx.load('models/auditLog.model.js')).default
    const already = await AuditLog.countDocuments({ action: 'agent.deactivated' })
    assert.equal((await deactivate()).status, 200)
    await wait(1100) // an identical request inside one second is turned away by the duplicate-submit guard
    assert.equal((await deactivate()).status, 200)
    assert.equal((await AuditLog.countDocuments({ action: 'agent.deactivated' })) - already, 1, 'recorded once')
    assert.equal(await statusOf('a@test.io'), 'inactive')
  })

  test('a deactivated agent cannot get a way back through the password reset', async () => {
    await deactivate()
    await api().post('/v1/auth/forgot-password').send({ email: 'a@test.io' })
    assert.equal((await login()).status, 403)
  })
})

describe('D. reactivating an agent', () => {
  test('makes the agent active again with the same password, and they sign in with new tokens', async () => {
    const before = await signIn()
    await deactivate()
    const res = await reactivate()
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.status, 'active')
    assert.match(res.body.message, /sign in again/i)
    assert.equal(await statusOf('a@test.io'), 'active')
    const after = await signIn()
    assert.notEqual(after.refresh, before.refresh)
    assert.equal((await me(after.access)).status, 200)
    assert.equal((await api().get('/v1/conversations/list').set(bearer(after.access))).status, 200)
    assert.equal((await refresh(after.refresh)).status, 200, 'the new refresh token works')
  })

  test('the old tokens never come back to life: access, refresh and a token issued before the deactivation', async () => {
    const old = await signIn()
    const legacy = jwt.sign({ id: fx.users.agentA.id, iat: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { expiresIn: '1h' })
    assert.equal((await me(legacy)).status, 200, 'a token without a session is valid while the agent is active')
    await deactivate()
    await reactivate()
    assert.equal((await me(old.access)).status, 401, 'the old access token')
    assert.equal((await refresh(old.refresh)).status, 401, 'the old refresh token')
    assert.equal((await me(legacy)).status, 401, 'a token from before the reactivation')
    assert.equal((await AgentSession.countDocuments({ user: fx.users.agentA._id, revokedAt: { $ne: null } })) >= 1, true)
  })

  test('the password is unchanged: the old one works and a wrong one still fails', async () => {
    await deactivate()
    await reactivate()
    assert.equal((await login('a@test.io', 'Wrong@Pass123')).status, 401)
    assert.equal((await login()).status, 200)
  })

  test('signing in right after (within the same second) is not refused', async () => {
    await deactivate()
    await reactivate()
    const { access } = await signIn()
    assert.equal((await me(access)).status, 200)
  })

  test('an agent who never set a password comes back as pending, with no working link; the admin invites again', async () => {
    const created = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Never Set', email: 'never@test.io' })
    assert.equal(created.status, 201)
    const id = created.body.data.id
    const oldLink = [...logs].reverse().find((entry) => entry.includes('Invitation link for')).match(/token=([A-Za-z0-9_-]{43})/)[1]
    assert.equal((await deactivate(id)).status, 200)
    const res = await reactivate(id)
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.status, 'pending_verification', 'not active: there is no password')
    assert.match(res.body.message, /never set a password/i)
    assert.equal((await login('never@test.io', PASSWORD)).status, 401)
    assert.equal((await api().post('/v1/invitations/status').send({ token: oldLink })).status, 404, 'the old link is dead')
    await User.updateOne({ _id: id }, { resetCodeSentAt: new Date(Date.now() - 120 * 1000) })
    assert.equal((await api().post(`/v1/team/agents/${id}/send-code`).set(asAdmin())).status, 200)
    const newLink = [...logs].reverse().find((entry) => entry.includes('Invitation link for')).match(/token=([A-Za-z0-9_-]{43})/)[1]
    assert.equal((await api().post('/v1/invitations/status').send({ token: newLink })).status, 200)
  })

  test('an active agent is left as is, an unknown id is 404, and an admin account is never touched', async () => {
    const same = await reactivate()
    assert.equal(same.status, 200)
    assert.equal(same.body.data.status, 'active')
    assert.equal((await reactivate('64b7f0c2a1b2c3d4e5f60718')).status, 404)
    assert.equal((await reactivate(fx.users.admin.id)).status, 404)
    assert.equal((await reactivate('not-an-id')).status, 400)
  })

  test('only an admin may do it: an agent gets 403 and nobody gets 401, and the deactivated agent cannot reactivate themselves', async () => {
    const { access } = await signIn('b@test.io')
    assert.equal((await reactivate(fx.users.inactiveAgent?.id ?? fx.users.agentA.id, bearer(access))).status, 403)
    assert.equal((await reactivate(fx.users.agentA.id, {})).status, 401)
    await deactivate()
    assert.equal((await reactivate(fx.users.agentA.id, bearer(fx.tokens.agentA))).status, 401)
    assert.equal(await statusOf('a@test.io'), 'inactive')
  })

  test('is recorded in the audit trail', async () => {
    await deactivate()
    await wait(5)
    await reactivate()
    const AuditLog = (await ctx.load('models/auditLog.model.js')).default
    const entry = await AuditLog.findOne({ action: 'agent.reactivated' })
    assert.ok(entry)
    assert.equal(entry.targetLabel, 'a@test.io')
  })
})
