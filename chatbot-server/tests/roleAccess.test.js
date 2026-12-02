// Role-based access tests for the whole Admin / Agent system: sign-in per role and account status, the permission
// matrix of every dashboard endpoint, admin-only agent CRUD (including attempts to set role / status), and what
// deactivating an agent or changing their password does to their existing sessions (REST and Socket.IO).
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { io as connect } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
const open = []

before(async () => {
  // The matrix calls the rate-limited sign-in and profile security routes once per role, and later tests sign in again: the
  // sign-in limit (30 per 15 minutes per IP) has its own tests.
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '1000'
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})
afterEach(() => {
  while (open.length) open.pop().disconnect()
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const PASSWORD = 'Test@12345'

/** Connects an agent socket and resolves once connected (rejects on connect_error). */
const socketFor = (token) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })

/** Resolves with the disconnect reason, or rejects if the socket is still open after `ms`. */
const disconnected = (socket, ms = 2000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket stayed connected')), ms)
    socket.once('disconnect', (reason) => {
      clearTimeout(timer)
      resolve(reason)
    })
  })

/** A token for `user` issued `secondsAgo` in the past (a session that existed before a change). */
const oldToken = (user, secondsAgo = 60) =>
  jwt.sign({ id: user.id, iat: Math.floor(Date.now() / 1000) - secondsAgo }, process.env.JWT_SECRET, { expiresIn: '7d' })

describe('sign-in per role and account status', () => {
  test('dashboard sign-in: admin and agent get a session with their own role', async () => {
    for (const [email, role] of [['admin@test.io', 'admin'], ['a@test.io', 'agent']]) {
      const res = await api().post('/v1/auth/admin/login').send({ email, password: PASSWORD })
      assert.equal(res.status, 200, email)
      assert.equal(res.body.data.user.role, role)
      assert.equal(res.body.data.token, undefined, 'the token is only in the cookie')
      assert.equal(res.body.data.user.password, undefined)
    }
  })

  test('the dashboard sign-in refuses a public user account', async () => {
    const userOnAdmin = await api().post('/v1/auth/admin/login').send({ email: 'user@test.io', password: PASSWORD })
    assert.equal(userOnAdmin.status, 403)
    assert.equal(userOnAdmin.body.message, 'This sign-in is for admin and agent accounts. Demo customers sign in at /customer/login.')
  })

  test('an inactive agent cannot sign in; a wrong password does not reveal the account state', async () => {
    const right = await api().post('/v1/auth/admin/login').send({ email: 'gone@test.io', password: PASSWORD })
    assert.equal(right.status, 403)
    assert.equal(right.body.message, 'Your account is inactive. Contact your administrator.')
    assert.equal(right.body.data, null)
    const wrong = await api().post('/v1/auth/admin/login').send({ email: 'gone@test.io', password: 'Wrong@12345' })
    assert.equal(wrong.status, 401)
    const missing = await api().post('/v1/auth/admin/login').send({ email: 'nobody@test.io', password: PASSWORD })
    assert.equal(missing.status, 401)
    assert.equal(wrong.body.message, missing.body.message)
  })

  test('there is no public sign-up and no user sign-in', async () => {
    const body = { name: 'Mallory', email: 'm@test.io', password: PASSWORD, role: 'admin' }
    for (const path of ['/v1/auth/register', '/v1/auth/register-user']) {
      assert.equal((await api().post(path).send(body)).status, 404, path)
    }
    assert.equal((await api().post('/v1/auth/login').send({ email: 'user@test.io', password: PASSWORD })).status, 404)
    assert.equal(await ctx.models.User.countDocuments({ email: 'm@test.io' }), 0)
  })
})

// Every protected dashboard endpoint, with the role permission it needs. `agent: true` = part of the inbox.
// Bodies are minimal: a 400 still proves the request got past authentication and authorization.
const ENDPOINTS = [
  { method: 'get', path: '/v1/conversations/list', agent: true },
  { method: 'post', path: '/v1/conversations/send-message', agent: true },
  { method: 'post', path: '/v1/conversations/status', agent: true },
  { method: 'post', path: '/v1/conversations/labels', agent: true },
  { method: 'post', path: '/v1/conversations/priority', agent: true },
  { method: 'post', path: '/v1/conversations/assign', agent: true },
  { method: 'post', path: '/v1/conversations/read', agent: true },
  { method: 'get', path: '/v1/quick-replies', agent: true },
  { method: 'get', path: '/v1/team', agent: true },
  { method: 'get', path: '/v1/channels' },
  { method: 'post', path: '/v1/channels/messenger/connect' },
  { method: 'post', path: '/v1/channels/messenger/disconnect' },
  { method: 'get', path: '/v1/contacts/list' },
  { method: 'post', path: '/v1/contacts/save' },
  { method: 'post', path: '/v1/contacts/delete' },
  { method: 'post', path: '/v1/contacts/history' },
  { method: 'post', path: '/v1/help-center/articles/save' },
  { method: 'post', path: '/v1/help-center/articles/status' },
  { method: 'get', path: '/v1/profile', agent: true },
  { method: 'put', path: '/v1/profile/update', agent: true },
  { method: 'put', path: '/v1/profile/preferences', agent: true },
  { method: 'put', path: '/v1/profile/availability', agent: true },
  { method: 'put', path: '/v1/profile/avatar', agent: true },
  { method: 'post', path: '/v1/profile/change-password', agent: true },
  { method: 'post', path: '/v1/quick-replies/save' },
  { method: 'post', path: '/v1/quick-replies/delete' },
  { method: 'get', path: '/v1/reports/overview' },
  { method: 'get', path: '/v1/audit/list' },
  { method: 'get', path: '/v1/reports/export' },
  { method: 'post', path: '/v1/team/invite' },
  { method: 'post', path: '/v1/team/remove' },
  { method: 'get', path: '/v1/team/agents' },
  { method: 'post', path: '/v1/team/agents' },
  { method: 'get', path: '/v1/team/agents/:id' },
  { method: 'patch', path: '/v1/team/agents/:id' },
  { method: 'post', path: '/v1/team/agents/:id/deactivate' },
  { method: 'post', path: '/v1/team/agents/:id/reactivate' },
  { method: 'post', path: '/v1/team/agents/:id/delete' },
]

/** Sends one endpoint request as `token` (or anonymously); `:id` becomes agent B's id. */
const call = (endpoint, token) => {
  const req = api()[endpoint.method](endpoint.path.replace(':id', fx.users.agentB.id))
  if (token) req.set(as(token))
  return endpoint.method === 'get' ? req : req.send({})
}

describe('API authorization matrix', () => {
  for (const endpoint of ENDPOINTS) {
    const name = `${endpoint.method.toUpperCase()} ${endpoint.path}`
    test(`${name}: admin allowed, agent ${endpoint.agent ? 'allowed' : '403'}, user 403, inactive / none 401`, async () => {
      const admin = await call(endpoint, fx.tokens.admin)
      assert.ok(![401, 403].includes(admin.status), `admin got ${admin.status}`)
      const agent = await call(endpoint, fx.tokens.agentA)
      if (endpoint.agent) assert.ok(![401, 403].includes(agent.status), `agent got ${agent.status}`)
      else assert.equal(agent.status, 403, 'agent')
      assert.equal((await call(endpoint, fx.tokens.publicUser)).status, 403, 'public user')
      assert.equal((await call(endpoint, fx.tokens.inactiveAgent)).status, 401, 'inactive agent')
      assert.equal((await call(endpoint, null)).status, 401, 'no token')
    })
  }

  test('a forged token (wrong secret) or an unknown user id is rejected', async () => {
    const forged = jwt.sign({ id: fx.users.admin.id }, 'not-the-secret')
    const ghost = jwt.sign({ id: '0123456789abcdef01234567' }, process.env.JWT_SECRET)
    for (const token of [forged, ghost]) assert.equal((await call(ENDPOINTS.at(-5), token)).status, 401)
  })
})

describe('agent CRUD (admin only)', () => {
  test('a phone that is not a real international number is refused on create and edit', async () => {
    const create = await api().post('/v1/team/agents').set(as(fx.tokens.admin)).send({ name: 'Bad Phone', email: 'badphone@test.io', countryCallingCode: '+91', mobileNumber: '555' })
    assert.equal(create.status, 400)
    const edit = await api().patch(`/v1/team/agents/${fx.users.agentA.id}`).set(as(fx.tokens.admin)).send({ phone: '+91123' })
    assert.equal(edit.status, 400)
  })

  test('a password sent with a new agent is ignored: the account is a pending invitation and the password does not work', async () => {
    const res = await api()
      .post('/v1/team/agents')
      .set(as(fx.tokens.admin))
      .send({ name: 'Priya', email: 'Priya@Test.io', countryCallingCode: '+91', mobileNumber: '9876543210', password: 'Strong@123' })
    assert.equal(res.status, 201)
    assert.deepEqual(
      { name: res.body.data.name, email: res.body.data.email, role: res.body.data.role, status: res.body.data.status },
      { name: 'Priya', email: 'priya@test.io', role: 'agent', status: 'pending_verification' },
    )
    assert.equal(res.body.data.password, undefined)
    const login = await api().post('/v1/auth/admin/login').send({ email: 'priya@test.io', password: 'Strong@123' })
    assert.equal(login.status, 401)
  })

  test('create without a password: an unexpired invitation link is issued instead', async () => {
    const res = await api().post('/v1/team/agents').set(as(fx.tokens.admin)).send({ name: 'Ravi', email: 'ravi@test.io', countryCallingCode: '+91', mobileNumber: '9000066666' })
    assert.equal(res.status, 201)
    const saved = await ctx.models.User.findOne({ email: 'ravi@test.io' }).select('+inviteTokenHash +inviteExpiresAt')
    assert.ok(saved.inviteTokenHash)
    assert.ok(saved.inviteExpiresAt > new Date())
  })

  test('role and status in the request are ignored: nobody becomes an admin through the agent API', async () => {
    const created = await api()
      .post('/v1/team/agents')
      .set(as(fx.tokens.admin))
      .send({ name: 'Sneaky', email: 'sneaky@test.io', countryCallingCode: '+91', mobileNumber: '9876543211', role: 'admin', status: 'active' })
    assert.equal(created.status, 201)
    assert.equal(created.body.data.role, 'agent')
    assert.equal(created.body.data.status, 'pending_verification')
    const patched = await api().patch(`/v1/team/agents/${created.body.data.id}`).set(as(fx.tokens.admin)).send({ name: 'Still Agent', role: 'admin' })
    assert.equal(patched.status, 200)
    assert.equal((await ctx.models.User.findById(created.body.data.id)).role, 'agent')
  })

  test('validation: required fields, email format, duplicate email (any role, any case); there is no password to check', async () => {
    const post = (body) => api().post('/v1/team/agents').set(as(fx.tokens.admin)).send(body)
    assert.equal((await post({ email: 'x@test.io' })).status, 400)
    assert.equal((await post({ name: 'X', email: 'x@test.io' })).status, 400)
    assert.equal((await post({ name: 'Xavier', email: 'not-an-email' })).status, 400)
    assert.equal((await post({ name: 'Xavier', email: 'x@test.io', countryCallingCode: '+91' })).status, 400, 'a country code without a number')
    for (const email of ['a@test.io', 'ADMIN@test.io', 'user@test.io']) {
      const res = await post({ name: 'Copy', email, countryCallingCode: '+91', mobileNumber: '9000077777' })
      assert.equal(res.status, 409, email)
      assert.equal(res.body.message, 'An account with this email already exists.')
    }
  })

  test('list (with status filter) and view only ever return agents', async () => {
    const all = await api().get('/v1/team/agents').set(as(fx.tokens.admin))
    assert.deepEqual(all.body.data.map((agent) => agent.email).sort(), ['a@test.io', 'b@test.io', 'gone@test.io'])
    for (const agent of all.body.data) {
      assert.equal(agent.role, 'agent')
      assert.ok(agent.createdAt)
      assert.equal(agent.password, undefined)
    }
    const inactive = await api().get('/v1/team/agents?status=inactive').set(as(fx.tokens.admin))
    assert.deepEqual(inactive.body.data.map((agent) => agent.email), ['gone@test.io'])
    assert.equal((await api().get('/v1/team/agents?status=bogus').set(as(fx.tokens.admin))).status, 400)
    assert.equal((await api().get(`/v1/team/agents/${fx.users.agentA.id}`).set(as(fx.tokens.admin))).body.data.email, 'a@test.io')
    for (const id of [fx.users.admin.id, fx.users.publicUser.id, '0123456789abcdef01234567']) {
      assert.equal((await api().get(`/v1/team/agents/${id}`).set(as(fx.tokens.admin))).status, 404, id)
    }
    assert.equal((await api().get('/v1/team/agents/not-an-id').set(as(fx.tokens.admin))).status, 400)
  })

  test('edit: name / email / phone saved; email conflicts, empty updates and non-agents are refused', async () => {
    const patch = (id, body) => api().patch(`/v1/team/agents/${id}`).set(as(fx.tokens.admin)).send(body)
    const res = await patch(fx.users.agentA.id, { name: 'Agent Alpha', email: 'alpha@test.io', phone: '+919123456781' })
    assert.equal(res.status, 200)
    assert.deepEqual([res.body.data.name, res.body.data.email, res.body.data.phone], ['Agent Alpha', 'alpha@test.io', '+919123456781'])
    assert.equal((await patch(fx.users.agentA.id, { email: 'b@test.io' })).status, 409)
    assert.equal((await patch(fx.users.agentA.id, {})).status, 400)
    assert.equal((await patch(fx.users.admin.id, { name: 'Pwned' })).status, 404)
    assert.equal((await ctx.models.User.findById(fx.users.admin._id)).name, 'Admin')
  })

  test('deactivate: idempotent, never touches admins, and blocks the agent everywhere at once', async () => {
    const socket = await socketFor(fx.tokens.agentB)
    const closed = disconnected(socket)
    const res = await api().post(`/v1/team/agents/${fx.users.agentB.id}/deactivate`).set(as(fx.tokens.admin))
    assert.equal(res.status, 200)
    assert.equal(res.body.data.status, 'inactive')
    assert.equal(await closed, 'io server disconnect')
    assert.equal((await api().get('/v1/conversations/list').set(as(fx.tokens.agentB))).status, 401)
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'b@test.io', password: PASSWORD })).status, 403)
    await assert.rejects(socketFor(fx.tokens.agentB), /unauthorized/)
    // Wait out the duplicate-submit cooldown (middleware/duplicateGuard.js), otherwise the repeat is a 409.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentB.id}/deactivate`).set(as(fx.tokens.admin))).status, 200)
    assert.equal((await api().post(`/v1/team/agents/${fx.users.admin.id}/deactivate`).set(as(fx.tokens.admin))).status, 404)
    assert.equal((await ctx.models.User.findById(fx.users.admin._id)).status, 'active')
    // Gone from the inbox assign menu, still listed for the admin.
    const team = await api().get('/v1/team').set(as(fx.tokens.admin))
    assert.ok(!team.body.data.some((member) => member.id === fx.users.agentB.id))
  })

  test('delete: removes the account and its sessions, returns open chats to the queue, keeps resolved history, never touches admins', async () => {
    const { Conversation, Message } = ctx.models
    const resolved = await Conversation.create({ contact: fx.conversations.ofB.contact, inbox: 'Website', status: 'resolved', assignee: fx.users.agentB._id, assigneeName: 'Agent B' })
    const socket = await socketFor(fx.tokens.agentB)
    const closed = disconnected(socket)

    const res = await api().post(`/v1/team/agents/${fx.users.agentB.id}/delete`).set(as(fx.tokens.admin))
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.id, fx.users.agentB.id)
    assert.equal(await closed, 'io server disconnect')
    assert.equal(await ctx.models.User.findById(fx.users.agentB._id), null, 'the account is gone')
    assert.equal((await api().get('/v1/conversations/list').set(as(fx.tokens.agentB))).status, 401)
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'b@test.io', password: PASSWORD })).status, 401)

    const open = await Conversation.findById(fx.ids.ofB)
    assert.equal(open.assignee, null)
    assert.equal(open.assigneeName, null, 'an open chat is back in the unassigned queue')
    const history = await Conversation.findById(resolved._id)
    assert.equal(history.assignee, null)
    assert.equal(history.assigneeName, 'Agent B', 'a resolved chat keeps the name')
    const queue = await api().get('/v1/conversations/list').set(as(fx.tokens.agentA))
    assert.ok(queue.body.data.conversations.some((conversation) => conversation.id === fx.ids.ofB), 'other agents can claim it')
    assert.ok((await Message.countDocuments({ conversation: fx.ids.ofB })) > 0, 'messages stay')

    const team = await api().get('/v1/team').set(as(fx.tokens.admin))
    assert.ok(!team.body.data.some((member) => member.id === fx.users.agentB.id))
    await new Promise((resolve) => setTimeout(resolve, 1100))
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentB.id}/delete`).set(as(fx.tokens.admin))).status, 404, 'already gone')
    assert.equal((await api().post(`/v1/team/agents/${fx.users.admin.id}/delete`).set(as(fx.tokens.admin))).status, 404, 'admins cannot be deleted')
    assert.ok(await ctx.models.User.findById(fx.users.admin._id))
  })

  test('agents cannot use any agent-management endpoint, even on themselves', async () => {
    const own = fx.users.agentA.id
    assert.equal((await api().get('/v1/team/agents').set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().post('/v1/team/agents').set(as(fx.tokens.agentA)).send({ name: 'Evil', email: 'e@test.io' })).status, 403)
    assert.equal((await api().get(`/v1/team/agents/${own}`).set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().patch(`/v1/team/agents/${own}`).set(as(fx.tokens.agentA)).send({ name: 'Admin?' })).status, 403)
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentB.id}/deactivate`).set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentB.id}/delete`).set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await ctx.models.User.findById(fx.users.agentB._id)).status, 'active')
  })
})

describe('password changes end existing sessions', () => {
  test('an admin cannot set an agent password: the request is refused and the agent stays signed in (REST and socket)', async () => {
    const before = oldToken(fx.users.agentA)
    const socket = await socketFor(before)
    const res = await api().patch(`/v1/team/agents/${fx.users.agentA.id}`).set(as(fx.tokens.admin)).send({ password: 'Fresh@12345' })
    assert.equal(res.status, 400)
    assert.equal(socket.connected, true)
    assert.equal((await api().get('/v1/conversations/list').set(as(before))).status, 200)
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'a@test.io', password: 'Fresh@12345' })).status, 401, 'the password was not stored')
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'a@test.io', password: PASSWORD })).status, 200, 'the old password still works')
  })

  test('editing other fields keeps the agent signed in', async () => {
    const before = oldToken(fx.users.agentA)
    const socket = await socketFor(before)
    await api().patch(`/v1/team/agents/${fx.users.agentA.id}`).set(as(fx.tokens.admin)).send({ name: 'Renamed' })
    assert.equal(socket.connected, true)
    assert.equal((await api().get('/v1/conversations/list').set(as(before))).status, 200)
  })

  test('a password reset by email also ends sessions issued before it', async () => {
    const before = oldToken(fx.users.admin)
    const user = await ctx.models.User.findById(fx.users.admin._id)
    user.password = 'Another@123'
    await user.save()
    assert.equal((await api().get('/v1/profile').set(as(before))).status, 401)
    const login = await api().post('/v1/auth/admin/login').send({ email: 'admin@test.io', password: 'Another@123' })
    assert.equal((await api().get('/v1/profile').set(as(ctx.sessionToken(login)))).status, 200)
  })
})
