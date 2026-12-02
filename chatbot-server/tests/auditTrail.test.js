// Tests for the audit trail of administrative and security actions: who did what to which account, when, with only
// non-sensitive facts, and nothing recorded for an action that was refused or failed. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { io as connectSocket } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let AuditLog

before(async () => {
  ctx = await startTestServer()
  AuditLog = (await ctx.load('models/auditLog.model.js')).default
  await AuditLog.syncIndexes()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await AuditLog.deleteMany({})
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const admin = () => as(fx.tokens.admin)
const entries = (filter = {}) => AuditLog.find(filter).sort({ createdAt: 1 })
const actions = async (filter) => (await entries(filter)).map((entry) => entry.action)

/** True when none of `secrets` appears anywhere in the stored entries (a log must never hold them). */
const holdsNone = async (...secrets) => {
  const text = JSON.stringify(await AuditLog.find({}).lean())
  return secrets.every((secret) => !text.includes(secret))
}

describe('agent accounts', () => {
  test('inviting an agent is recorded with the admin as actor and no code, password or phone', async () => {
    const res = await api().post('/v1/team/invite').set(admin()).send({ name: 'Nia', email: 'nia@test.io', countryCallingCode: '+91', mobileNumber: '9000011111' })
    assert.equal(res.status, 201, res.body.message)
    const [entry] = await entries()
    assert.equal(entry.action, 'agent.invited')
    assert.equal(String(entry.actor), String(fx.users.admin._id))
    assert.equal(entry.actorLabel, 'admin@test.io')
    assert.equal(entry.targetType, 'user')
    assert.equal(entry.targetLabel, 'nia@test.io')
    assert.equal(String(entry.target), res.body.data.id)
    assert.ok(Date.now() - entry.createdAt.getTime() < 10 * 1000)
    assert.ok(await holdsNone('+91 90000 11111', 'resetCode'))
  })

  test('creating an agent is one invitation event; a password sent with it is ignored and never logged', async () => {
    const withPassword = await api().post('/v1/team/agents').set(admin()).send({ name: 'Omar', email: 'omar@test.io', countryCallingCode: '+91', mobileNumber: '9000011111', password: 'Sup3r!Secret1' })
    assert.equal(withPassword.status, 201, withPassword.body.message)
    const invited = await api().post('/v1/team/agents').set(admin()).send({ name: 'Pia', email: 'pia@test.io', countryCallingCode: '+91', mobileNumber: '9000022222' })
    assert.equal(invited.status, 201, invited.body.message)
    const [first, second] = await entries()
    assert.equal(first.action, 'agent.created')
    assert.equal(second.action, 'agent.created')
    assert.equal(first.meta?.passwordSetByAdmin, undefined, 'an admin can no longer set a password, so there is nothing to record about it')
    assert.ok(await holdsNone('Sup3r!Secret1'))
    // The stored password hash is not in the log either.
    const omar = await ctx.models.User.findOne({ email: 'omar@test.io' }).select('+password')
    assert.ok(await holdsNone(omar.password))
  })

  test('an update records the names of the changed fields, not their values', async () => {
    const id = String(fx.users.agentB._id)
    const res = await api().patch(`/v1/team/agents/${id}`).set(admin()).send({ name: 'Bea Renamed', email: 'bea.new@test.io', phone: '+919123456780' })
    assert.equal(res.status, 200, res.body.message)
    const [entry] = await entries()
    assert.equal(entry.action, 'agent.updated')
    assert.deepEqual([...entry.meta.fields].sort(), ['email', 'name', 'phone'])
    assert.equal(entry.targetLabel, 'bea.new@test.io')
    assert.ok(await holdsNone('Bea Renamed', '+1 555 0100', 'b@test.io'))
  })

  test('an update that changes nothing records nothing', async () => {
    const agent = fx.users.agentB
    const res = await api().patch(`/v1/team/agents/${agent._id}`).set(admin()).send({ name: agent.name, email: agent.email })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(await AuditLog.countDocuments(), 0)
  })

  test('an admin cannot change an agent password: the request is refused, nothing is logged, and the password appears nowhere', async () => {
    const res = await api().patch(`/v1/team/agents/${fx.users.agentB._id}`).set(admin()).send({ password: 'Brand!New1Pass' })
    assert.equal(res.status, 400)
    assert.deepEqual(await actions(), [])
    assert.ok(await holdsNone('Brand!New1Pass'))
  })

  test('deactivating is recorded once, an agent that is already inactive adds nothing; the older remove route too', async () => {
    const id = String(fx.users.agentA._id)
    assert.equal((await api().post(`/v1/team/agents/${id}/deactivate`).set(admin())).status, 200)
    assert.deepEqual(await actions(), ['agent.deactivated'])
    assert.equal((await api().post(`/v1/team/agents/${fx.users.inactiveAgent._id}/deactivate`).set(admin())).status, 200)
    assert.deepEqual(await actions(), ['agent.deactivated'])
    const removed = await api().post('/v1/team/remove').set(admin()).send({ userId: String(fx.users.agentB._id) })
    assert.equal(removed.status, 200, removed.body.message)
    assert.deepEqual(await actions(), ['agent.deactivated', 'agent.deactivated'])
  })

  test('deleting records how many open conversations went back to the queue, and keeps the email as the label', async () => {
    const agent = fx.users.agentA
    const res = await api().post(`/v1/team/agents/${agent._id}/delete`).set(admin())
    assert.equal(res.status, 200, res.body.message)
    const [entry] = await entries()
    assert.equal(entry.action, 'agent.deleted')
    assert.equal(entry.targetLabel, 'a@test.io')
    assert.equal(entry.meta.conversationsReturnedToQueue, 1)
    assert.equal(await ctx.models.User.exists({ _id: agent._id }), null)
  })

  test('a refused or failed action leaves no entry', async () => {
    const id = String(fx.users.agentB._id)
    // An agent and a visitor without any sign-in cannot do it.
    assert.equal((await api().post(`/v1/team/agents/${id}/delete`).set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().post('/v1/team/invite').set(as(fx.tokens.agentA)).send({ name: 'Xavier', email: 'x@test.io' })).status, 403)
    assert.equal((await api().post('/v1/team/agents').send({ name: 'Xavier', email: 'x@test.io' })).status, 401)
    // The email is taken, the agent does not exist, an admin cannot be removed.
    assert.equal((await api().post('/v1/team/invite').set(admin()).send({ name: 'Dup', email: 'a@test.io', countryCallingCode: '+91', mobileNumber: '9000033333' })).status, 409)
    assert.equal((await api().post(`/v1/team/agents/${'0'.repeat(24)}/delete`).set(admin())).status, 404)
    assert.equal((await api().post('/v1/team/remove').set(admin()).send({ userId: String(fx.users.admin._id) })).status, 403)
    assert.equal(await AuditLog.countDocuments(), 0)
    assert.equal((await ctx.models.User.findById(id)).status, 'active')
  })
})

describe('conversation assignment', () => {
  const assign = (token, conversationId, assigneeId) =>
    api().post('/v1/conversations/assign').set(as(token)).send({ conversationId: String(conversationId), assigneeId: String(assigneeId) })

  test('assigning a queued conversation is recorded with ids and the inbox only, never customer data', async () => {
    // The agent who receives it must be connected to the inbox, or the assignment is refused.
    await ctx.connectAgent(fx.tokens.agentA)
    const res = await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)
    assert.equal(res.status, 200, res.body.message)
    const [entry] = await entries()
    assert.equal(entry.action, 'conversation.assigned')
    assert.equal(entry.actorLabel, 'admin@test.io')
    assert.equal(entry.targetType, 'conversation')
    assert.equal(String(entry.target), String(fx.ids.queue))
    assert.equal(entry.targetLabel, 'Website')
    assert.deepEqual(entry.meta, { from: null, to: String(fx.users.agentA._id) })
    // The customer's name, email and message text are nowhere in the log.
    assert.ok(await holdsNone('Contact cq', 'cq@customer.io', 'Hello from'))
  })

  test('moving a conversation from one agent to another is a reassignment that names both', async () => {
    await ctx.connectAgent(fx.tokens.agentB)
    const res = await assign(fx.tokens.admin, fx.ids.ofA, fx.users.agentB._id)
    assert.equal(res.status, 200, res.body.message)
    const [entry] = await entries()
    assert.equal(entry.action, 'conversation.reassigned')
    assert.deepEqual(entry.meta, { from: String(fx.users.agentA._id), to: String(fx.users.agentB._id) })
  })

  test('an agent claiming a queued conversation is the actor of the entry', async () => {
    assert.equal((await assign(fx.tokens.agentA, fx.ids.queue, fx.users.agentA._id)).status, 200)
    const [entry] = await entries()
    assert.equal(entry.action, 'conversation.assigned')
    assert.equal(String(entry.actor), String(fx.users.agentA._id))
    assert.equal(entry.actorLabel, 'a@test.io')
  })

  test('two agents claiming the same queued conversation at once leave exactly one entry', async () => {
    const results = await Promise.all([assign(fx.tokens.agentA, fx.ids.queue, fx.users.agentA._id), assign(fx.tokens.agentB, fx.ids.queue, fx.users.agentB._id)])
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409])
    assert.equal(await AuditLog.countDocuments({ action: 'conversation.assigned' }), 1)
  })

  test('refused assignments leave nothing: not accessible, not an agent, nobody signed in', async () => {
    // agentB cannot even see agentA's conversation, an admin cannot be an assignee, and a visitor has no session.
    assert.equal((await assign(fx.tokens.agentB, fx.ids.ofA, fx.users.agentB._id)).status, 404)
    assert.equal((await assign(fx.tokens.admin, fx.ids.queue, fx.users.admin._id)).status, 400)
    assert.equal((await api().post('/v1/conversations/assign').send({ conversationId: String(fx.ids.queue), assigneeId: String(fx.users.agentA._id) })).status, 401)
    assert.equal(await AuditLog.countDocuments(), 0)
  })
})

describe('automatic reassignment', () => {
  const sockets = []
  after(() => sockets.forEach((socket) => socket.disconnect()))

  const goOnline = (key) =>
    new Promise((resolve, reject) => {
      const socket = connectSocket(ctx.baseUrl, { auth: { token: fx.tokens[key] }, transports: ['websocket'], reconnection: false, forceNew: true })
      sockets.push(socket)
      socket.once('connect', () => resolve(socket))
      socket.once('connect_error', reject)
    })

  test('a hand-over by the no-reply timer is recorded with the system as actor', async () => {
    const MINUTE = 60 * 1000
    await ctx.models.Conversation.updateOne(
      { _id: fx.ids.ofA },
      { 'lastPublicMessage.createdAt': new Date(Date.now() - 30 * MINUTE), assignedAt: new Date(Date.now() - 31 * MINUTE) },
    )
    await goOnline('agentA')
    await goOnline('agentB')
    const { runReassign } = await ctx.load('services/assignmentService.js')
    assert.equal(await runReassign(), 1)

    const [entry] = await entries()
    assert.equal(entry.action, 'conversation.auto_reassigned')
    assert.equal(entry.actor, null)
    assert.equal(entry.actorLabel, 'system')
    assert.equal(String(entry.target), String(fx.ids.ofA))
    assert.deepEqual(entry.meta, { from: String(fx.users.agentA._id), to: String(fx.users.agentB._id), reason: 'no_reply' })
    // The next pass finds nothing waiting, so nothing more is recorded.
    assert.equal(await runReassign(), 0)
    assert.equal(await AuditLog.countDocuments(), 1)
  })
})

describe('sign-in and passwords', () => {
  const login = (email, password) => api().post('/v1/auth/admin/login').send({ email, password })

  /** Runs `work` with console.log captured and returns the 6-digit code the server printed for `email` (no SMTP in tests). */
  const captureCode = async (email, work) => {
    const lines = []
    const original = console.log
    console.log = (...args) => lines.push(args.join(' '))
    try {
      await work()
    } finally {
      console.log = original
    }
    return lines.find((text) => text.includes(email) && /code for/i.test(text))?.match(/(\d{6})\s*$/)?.[1]
  }

  test('a wrong password for an existing account is recorded, an unknown email is not, and the attempt is never stored', async () => {
    assert.equal((await login('a@test.io', 'Wrong@Pass999')).status, 401)
    assert.equal((await login('nobody@test.io', 'Wrong@Pass999')).status, 401)
    const found = await entries()
    assert.equal(found.length, 1)
    assert.equal(found[0].action, 'auth.login_failed')
    assert.deepEqual(found[0].meta, { reason: 'wrong_password' })
    assert.equal(found[0].actorLabel, 'a@test.io')
    assert.equal(found[0].targetLabel, 'a@test.io')
    assert.ok(await holdsNone('Wrong@Pass999', 'nobody@test.io'))
  })

  test('a refused sign-in of a real account says why: inactive, or a role that cannot sign in', async () => {
    assert.equal((await login('gone@test.io', 'Test@12345')).status, 403)
    assert.equal((await login('user@test.io', 'Test@12345')).status, 403)
    const found = await entries()
    assert.deepEqual(found.map((entry) => [entry.action, entry.targetLabel, entry.meta.reason]), [
      ['auth.login_denied', 'gone@test.io', 'inactive'],
      ['auth.login_denied', 'user@test.io', 'role'],
    ])
  })

  test('a successful staff sign-in is not recorded', async () => {
    assert.equal((await login('admin@test.io', 'Test@12345')).status, 200)
    assert.equal((await login('a@test.io', 'Test@12345')).status, 200)
    assert.equal(await AuditLog.countDocuments(), 0)
  })

  test('a reset is recorded when asked for and when finished, with neither the code nor the new password', async () => {
    assert.equal((await api().post('/v1/auth/forgot-password').send({ email: 'nobody@test.io' })).status, 200)
    assert.equal(await AuditLog.countDocuments(), 0)

    let asked
    const code = await captureCode('b@test.io', async () => {
      asked = await api().post('/v1/auth/forgot-password').send({ email: 'b@test.io' })
    })
    assert.equal(asked.status, 200)
    assert.match(code, /^\d{6}$/)
    const done = await api().post('/v1/auth/reset-password').send({ email: 'b@test.io', code, password: 'Reset!Pass123' })
    assert.equal(done.status, 200, done.body.message)
    assert.deepEqual(await actions(), ['auth.password_reset_requested', 'auth.password_reset'])
    const [, finished] = await entries()
    assert.equal(finished.actorLabel, 'b@test.io')
    assert.equal(finished.targetLabel, 'b@test.io')
    assert.ok(await holdsNone(code, 'Reset!Pass123'))
  })

  test('too many wrong codes lock the code, and that is recorded once', async () => {
    // Another account than the reset test above: the same request twice in a row is answered 409 by the duplicate guard.
    await captureCode('a@test.io', () => api().post('/v1/auth/forgot-password').send({ email: 'a@test.io' }))
    const messages = []
    for (let i = 0; i < 5; i += 1) {
      const res = await api().post('/v1/auth/verify-reset-code').send({ email: 'a@test.io', code: '000000' })
      messages.push(`${res.status} ${res.body.message}`)
    }
    assert.match(messages.at(-1), /^400 Too many wrong attempts/, messages.join(' | '))
    assert.equal(await AuditLog.countDocuments({ action: 'auth.reset_code_locked' }), 1)
  })

  test('changing your own password is recorded; a wrong current password is recorded as a failure; no password is stored', async () => {
    const change = (currentPassword, newPassword) =>
      api().post('/v1/profile/change-password').set(as(fx.tokens.agentA)).send({ currentPassword, newPassword, confirmPassword: newPassword })
    assert.equal((await change('Not@Right123', 'Fresh!Pass456')).status, 400)
    assert.equal((await change('Test@12345', 'Fresh!Pass456')).status, 200)
    const found = await entries()
    assert.deepEqual(found.map((entry) => entry.action), ['auth.password_change_failed', 'auth.password_changed'])
    assert.equal(found[1].actorLabel, 'a@test.io')
    assert.ok(await holdsNone('Not@Right123', 'Test@12345', 'Fresh!Pass456'))
  })
})

describe('workspace settings and channels', () => {
  const realFetch = globalThis.fetch
  after(() => {
    globalThis.fetch = realFetch
  })

  const workspaceName = async () => (await api().get('/v1/workspace').set(admin())).body.data.settings.name
  const channel = (token, path, body) => api().post(`/v1/channels/${path}`).set(as(token)).send(body)

  test('changing settings records which settings changed, not their values', async () => {
    const before = (await api().get('/v1/workspace').set(admin())).body.data.settings
    const res = await api()
      .put('/v1/workspace/update')
      .set(admin())
      .send({ name: 'Renamed Workspace', language: before.language, autoResolve: before.autoResolve })
    assert.equal(res.status, 200, res.body.message)
    const [entry] = await entries({ action: 'workspace.updated' })
    assert.equal(entry.actorLabel, 'admin@test.io')
    assert.deepEqual(entry.meta.fields, ['name'])
    assert.ok(await holdsNone('Renamed Workspace'))
    // Saving the same settings again changes nothing, so nothing more is recorded.
    assert.equal((await api().put('/v1/workspace/update').set(admin()).send({ name: 'Renamed Workspace', language: before.language, autoResolve: before.autoResolve })).status, 200)
    assert.equal(await AuditLog.countDocuments({ action: 'workspace.updated' }), 1)
  })

  test('an agent cannot change settings, and nothing is recorded', async () => {
    const res = await api().put('/v1/workspace/update').set(as(fx.tokens.agentA)).send({ name: 'Hacked Name', language: 'en' })
    assert.equal(res.status, 403)
    assert.equal(await AuditLog.countDocuments(), 0)
  })

  test('connecting and disconnecting a channel records which channel, never a token or secret', async () => {
    globalThis.fetch = async (url) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).includes('/subscribed_apps') ? { success: true } : { id: 'PAGE1', name: 'Secret Page Name' }),
    })
    const connected = await channel(fx.tokens.admin, 'messenger/connect', { pageAccessToken: 'EAAB-page-token-123', appSecret: 'app-secret-456' })
    assert.equal(connected.status, 200, connected.body.message)
    const off = await channel(fx.tokens.admin, 'messenger/disconnect', {})
    assert.equal(off.status, 200, off.body.message)
    const found = await entries()
    assert.deepEqual(found.map((entry) => [entry.action, entry.targetType, entry.targetLabel]), [
      ['channel.connected', 'channel', 'messenger'],
      ['channel.disconnected', 'channel', 'messenger'],
    ])
    assert.deepEqual(found[0].meta, { channel: 'messenger' })
    assert.equal(found[0].actorLabel, 'admin@test.io')
    assert.ok(await holdsNone('EAAB-page-token-123', 'app-secret-456', 'Secret Page Name'))
  })

  test('a failed connect or a connect by an agent records nothing', async () => {
    globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Invalid token' } }) })
    assert.equal((await channel(fx.tokens.admin, 'messenger/connect', { pageAccessToken: 'bad-token', appSecret: 's' })).status, 400)
    assert.equal((await channel(fx.tokens.agentA, 'messenger/connect', { pageAccessToken: 'tok', appSecret: 's' })).status, 403)
    assert.equal((await channel(fx.tokens.agentA, 'messenger/disconnect', {})).status, 403)
    assert.equal(await AuditLog.countDocuments(), 0)
  })

  test('deleting the workspace: refusals are recorded, and the trail itself survives the deletion', async () => {
    const name = await workspaceName()
    const remove = (body) => api().post('/v1/workspace/delete').set(admin()).send(body)
    assert.equal((await remove({ confirmName: 'Not the name', password: 'Test@12345' })).status, 400)
    assert.equal((await remove({ confirmName: name, password: 'Wrong@Pass999' })).status, 400)
    assert.deepEqual((await entries()).map((entry) => [entry.action, entry.meta.reason]), [
      ['workspace.delete_refused', 'name_mismatch'],
      ['workspace.delete_refused', 'wrong_password'],
    ])
    assert.ok(await holdsNone('Not the name', 'Wrong@Pass999'))

    const done = await remove({ confirmName: name, password: 'Test@12345' })
    assert.equal(done.status, 200, done.body.message)
    // Everything else is gone, but the audit trail still holds the refusals and the deletion itself.
    assert.equal(await ctx.models.Conversation.countDocuments(), 0)
    assert.deepEqual(await actions(), ['workspace.delete_refused', 'workspace.delete_refused', 'workspace.deleted'])
    const deleted = (await entries({ action: 'workspace.deleted' }))[0]
    assert.equal(deleted.actorLabel, 'admin@test.io')
    assert.equal(deleted.meta.conversations, 5)
    assert.equal(deleted.meta.accounts, 4)
  })
})

describe('reading the audit trail', () => {
  const get = (token, query = {}) => {
    const req = api().get('/v1/audit/list').query(query)
    return token ? req.set(as(token)) : req
  }
  const emails = (res) => res.body.data.entries.map((entry) => entry.targetLabel)

  /** Five entries a day apart, newest first: e0 is the newest. */
  const seed = async () => {
    const base = Date.parse('2026-06-10T12:00:00Z')
    const rows = [
      ['agent.created', 'admin@test.io', 'user', 'e0@x.io'],
      ['agent.deleted', 'admin@test.io', 'user', 'e1@x.io'],
      ['auth.login_failed', 'e2@x.io', 'user', 'e2@x.io'],
      ['conversation.reassigned', 'a@test.io', 'conversation', 'Website'],
      ['workspace.updated', 'Admin@Test.io', 'workspace', 'settings'],
    ]
    await AuditLog.insertMany(
      rows.map(([action, actorLabel, targetType, targetLabel], index) => ({ action, actorLabel, targetType, targetLabel, createdAt: new Date(base - index * 24 * 60 * 60 * 1000) })),
    )
  }

  test('only an admin can read it: nobody, an agent, a legacy user and a demo account are all refused', async () => {
    await seed()
    const demo = await ctx.models.User.create({ name: 'Demo', email: 'demo@x.io', password: 'Test@12345', role: 'demo', demoExpiresAt: new Date(Date.now() + 86400000) })
    assert.equal((await get(null)).status, 401)
    for (const token of [fx.tokens.agentA, fx.tokens.publicUser, ctx.helper.generateAuthToken(demo)]) assert.equal((await get(token)).status, 403)
    assert.equal((await get(fx.tokens.admin)).status, 200)
  })

  test('is newest first, with the entry shape an admin needs and the action names for a filter menu', async () => {
    await seed()
    const res = await get(fx.tokens.admin)
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(emails(res), ['e0@x.io', 'e1@x.io', 'e2@x.io', 'Website', 'settings'])
    assert.equal(res.body.data.hasMore, false)
    assert.deepEqual(res.body.data.actions, ['agent.created', 'agent.deleted', 'auth.login_failed', 'conversation.reassigned', 'workspace.updated'])
    const [first] = res.body.data.entries
    assert.deepEqual(Object.keys(first).sort(), ['action', 'actor', 'actorLabel', 'createdAt', 'id', 'ip', 'target', 'targetLabel', 'targetType'].sort())
    assert.equal(typeof first.createdAt, 'number')
  })

  test('is paged by cursor without repeating or skipping an entry', async () => {
    await seed()
    const first = await get(fx.tokens.admin, { limit: 2 })
    assert.deepEqual(emails(first), ['e0@x.io', 'e1@x.io'])
    assert.equal(first.body.data.hasMore, true)
    const second = await get(fx.tokens.admin, { limit: 2, before: first.body.data.nextCursor })
    assert.deepEqual(emails(second), ['e2@x.io', 'Website'])
    assert.equal(second.body.data.actions, undefined)
    const third = await get(fx.tokens.admin, { limit: 2, before: second.body.data.nextCursor })
    assert.deepEqual(emails(third), ['settings'])
    assert.equal(third.body.data.hasMore, false)
    assert.equal(third.body.data.nextCursor, null)
  })

  test('filters by action, actor, target and type, and they combine', async () => {
    await seed()
    assert.deepEqual(emails(await get(fx.tokens.admin, { action: 'agent.deleted' })), ['e1@x.io'])
    // The actor text matches inside the label, ignoring capitals: both 'admin@test.io' and 'Admin@Test.io'.
    assert.deepEqual(emails(await get(fx.tokens.admin, { actor: 'ADMIN@test' })), ['e0@x.io', 'e1@x.io', 'settings'])
    assert.deepEqual(emails(await get(fx.tokens.admin, { target: 'e2@' })), ['e2@x.io'])
    assert.deepEqual(emails(await get(fx.tokens.admin, { targetType: 'conversation' })), ['Website'])
    assert.deepEqual(emails(await get(fx.tokens.admin, { actor: 'admin@test.io', targetType: 'workspace' })), ['settings'])
    // A typed pattern is taken literally.
    assert.deepEqual(emails(await get(fx.tokens.admin, { actor: '.*' })), [])
  })

  test('filters by calendar day in the viewer time zone, both days included', async () => {
    await seed()
    // Entries are at 12:00 UTC on Jun 10, 9, 8, 7, 6 (e0 .. settings).
    assert.deepEqual(emails(await get(fx.tokens.admin, { from: '2026-06-08', to: '2026-06-09' })), ['e1@x.io', 'e2@x.io'])
    assert.deepEqual(emails(await get(fx.tokens.admin, { from: '2026-06-09' })), ['e0@x.io', 'e1@x.io'])
    assert.deepEqual(emails(await get(fx.tokens.admin, { to: '2026-06-07' })), ['Website', 'settings'])
    // In India (UTC+5:30, tzOffset -330) 12:00 UTC is 17:30 the same day, so the days line up the same way.
    assert.deepEqual(emails(await get(fx.tokens.admin, { from: '2026-06-10', to: '2026-06-10', tzOffset: -330 })), ['e0@x.io'])
    // Far west (UTC-10, tzOffset 600): 12:00 UTC is 02:00 the same day; still Jun 10.
    assert.deepEqual(emails(await get(fx.tokens.admin, { from: '2026-06-10', to: '2026-06-10', tzOffset: 600 })), ['e0@x.io'])
  })

  test('bad filters are refused', async () => {
    for (const query of [{ action: 'Not An Action' }, { action: 'a'.repeat(70) }, { targetType: 'Bad-Type' }, { from: '2026-02-31' }, { from: '2026-06-10', to: '2026-06-01' }, { limit: 500 }, { limit: 0 }, { before: 'not-a-cursor' }, { tzOffset: 9999 }]) {
      assert.equal((await get(fx.tokens.admin, query)).status, 400, JSON.stringify(query))
    }
    // Operator injection through the query string is rejected before it reaches the database.
    assert.equal((await api().get('/v1/audit/list?actor[$ne]=x').set(admin())).status, 400)
  })

  test('is read-only: no route adds, changes or deletes an entry, and reading leaves no trace', async () => {
    await seed()
    const [entry] = await AuditLog.find().limit(1)
    for (const [method, path] of [
      ['post', '/v1/audit/list'],
      ['put', '/v1/audit/list'],
      ['patch', `/v1/audit/${entry.id}`],
      ['delete', `/v1/audit/${entry.id}`],
      ['delete', '/v1/audit/list'],
      ['post', '/v1/audit'],
    ]) {
      const res = await api()[method](path).set(admin()).send({ action: 'agent.created', actorLabel: 'forged' })
      assert.ok([404, 405].includes(res.status), `${method} ${path} answered ${res.status}`)
    }
    await get(fx.tokens.admin)
    assert.equal(await AuditLog.countDocuments(), 5)
    assert.equal(await AuditLog.countDocuments({ actorLabel: 'forged' }), 0)
  })

  test('an empty trail answers with an empty page', async () => {
    const res = await get(fx.tokens.admin)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data, { entries: [], hasMore: false, nextCursor: null, actions: [] })
  })
})

describe('retention', () => {
  const DAY = 24 * 60 * 60 * 1000
  let auditService

  before(async () => {
    ;({ auditService } = await ctx.load('services/auditService.js'))
  })

  /** Saves entries `ages` days old (newest ages last), labelled e<age>. */
  const seedAges = (...ages) =>
    AuditLog.insertMany(ages.map((age) => ({ action: 'agent.created', actorLabel: 'admin@test.io', targetType: 'user', targetLabel: `e${age}`, createdAt: new Date(Date.now() - age * DAY) })))
  const labels = async () => (await AuditLog.find().sort({ createdAt: 1 })).map((entry) => entry.targetLabel)

  test('entries are kept for a year unless AUDIT_RETENTION_DAYS says otherwise', async () => {
    const { env } = await ctx.load('config/env.js')
    assert.equal(env.auditRetentionDays, 365)
  })

  test('entries older than the limit are deleted, newer ones stay, and the deletion is recorded', async () => {
    await seedAges(400, 366, 364, 1)
    assert.equal(await auditService.prune({ days: 365 }), 2)
    const left = await AuditLog.find().sort({ createdAt: 1 })
    assert.deepEqual(left.map((entry) => entry.targetLabel), ['e364', 'e1', 'audit log'])
    const pruned = left.at(-1)
    assert.equal(pruned.action, 'audit.pruned')
    assert.equal(pruned.actorLabel, 'system')
    assert.deepEqual(pruned.meta, { deleted: 2, olderThanDays: 365 })
  })

  test('a pass with nothing old does nothing, so the trail is not filled with empty notes; the note itself is kept', async () => {
    await seedAges(10, 2)
    assert.equal(await auditService.prune({ days: 365 }), 0)
    assert.equal(await AuditLog.countDocuments(), 2)
    await seedAges(500)
    assert.equal(await auditService.prune({ days: 365 }), 1)
    assert.equal(await auditService.prune({ days: 365 }), 0)
    assert.equal(await AuditLog.countDocuments({ action: 'audit.pruned' }), 1)
  })

  test('0 days keeps everything', async () => {
    await seedAges(5000, 400)
    assert.equal(await auditService.prune({ days: 0 }), 0)
    assert.deepEqual(await labels(), ['e5000', 'e400'])
  })

  test('a large backlog is deleted in batches until none is left', async () => {
    await seedAges(900, 800, 700, 600, 500, 3)
    assert.equal(await auditService.prune({ days: 365, batchSize: 2 }), 5)
    assert.deepEqual(await labels(), ['e3', 'audit log'])
  })

  test('an admin sees the pruning in the Activity log, and can still not delete anything', async () => {
    await seedAges(400)
    await auditService.prune({ days: 365 })
    const res = await api().get('/v1/audit/list').set(admin())
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(res.body.data.entries.map((entry) => entry.action), ['audit.pruned'])
    assert.deepEqual(res.body.data.entries[0].meta, { deleted: 1, olderThanDays: 365 })
    assert.equal((await api().delete(`/v1/audit/${res.body.data.entries[0].id}`).set(admin())).status, 404)
    assert.equal(await AuditLog.countDocuments(), 1)
  })
})
