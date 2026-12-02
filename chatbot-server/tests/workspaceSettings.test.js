// Tests for Settings → General: who may read / save / delete the workspace settings, validation, the workspace name
// reaching every teammate, the auto-resolve pass (closing message, live events, "ignore waiting", off by default)
// and deleting the workspace. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { io } from 'socket.io-client'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let WorkspaceSettings
let QuickReply
let runAutoResolve

before(async () => {
  ctx = await startTestServer()
  WorkspaceSettings = (await ctx.load('models/workspaceSettings.model.js')).default
  QuickReply = (await ctx.load('models/quickReply.model.js')).default
  ;({ runAutoResolve } = await ctx.load('services/autoResolveService.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await Promise.all([WorkspaceSettings.deleteMany({}), QuickReply.deleteMany({})])
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const HOUR = 60 * 60 * 1000

// A valid PUT /v1/workspace/update body; `autoResolve` fields can be overridden.
const settingsBody = (autoResolve = {}, extra = {}) => ({
  name: 'Acme Support',
  language: 'en',
  autoResolve: { enabled: true, value: 1, unit: 'hours', message: 'Closing this chat. Reply any time to reopen it.', ignoreWaiting: false, ...autoResolve },
  ...extra,
})
const save = (body, token = fx.tokens.admin) => api().put('/v1/workspace/update').set(as(token)).send(body)

// Moves a conversation's last activity `ms` into the past; optionally appends a team reply so it is not "waiting".
const ageConversation = async (id, ms, { answered = false } = {}) => {
  if (answered) await ctx.seedMessage(id, { sender: 'agent', text: 'Anything else?', author: 'Agent A' })
  await ctx.models.Conversation.updateOne({ _id: id }, { $set: { lastMessageAt: new Date(Date.now() - ms) } })
}

describe('workspace settings access', () => {
  test('admin may read, save and delete; agent 403; public user 403; no token 401', async () => {
    const ok = await api().get('/v1/workspace').set(as(fx.tokens.admin))
    assert.equal(ok.status, 200, ok.body.message)
    for (const [token, status] of [[fx.tokens.agentA, 403], [fx.tokens.publicUser, 403], [fx.tokens.inactiveAgent, 401], [null, 401]]) {
      const headers = token ? as(token) : {}
      assert.equal((await api().get('/v1/workspace').set(headers)).status, status)
      assert.equal((await api().put('/v1/workspace/update').set(headers).send(settingsBody())).status, status)
      assert.equal((await api().post('/v1/workspace/delete').set(headers).send({ confirmName: 'x', password: 'Test@12345' })).status, status)
    }
    assert.equal(await ctx.models.Conversation.countDocuments(), 5, 'nothing deleted by refused requests')
  })

  test('first read creates the defaults: auto-resolve off, English, a workspace id, the languages on offer', async () => {
    const res = await api().get('/v1/workspace').set(as(fx.tokens.admin))
    const { settings, languages } = res.body.data
    assert.match(settings.id, /^[a-f\d]{24}$/)
    assert.equal(settings.language, 'en')
    assert.equal(settings.autoResolve.enabled, false)
    assert.deepEqual(languages, ['en'])
    assert.equal(settings.key, undefined, 'internal key hidden')
  })
})

describe('saving workspace settings', () => {
  test('saves and returns the rule; a new name reaches every admin and agent, not public users', async () => {
    const res = await save(settingsBody({ value: 3, unit: 'days' }))
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.settings.name, 'Acme Support')
    assert.deepEqual(res.body.data.settings.autoResolve, {
      enabled: true, value: 3, unit: 'days', message: 'Closing this chat. Reply any time to reopen it.', ignoreWaiting: false,
    })
    const users = await ctx.models.User.find().lean()
    for (const user of users) {
      assert.equal(user.workspace === 'Acme Support', ['admin', 'agent'].includes(user.role), `${user.email} workspace`)
    }
    const me = await api().get('/v1/auth/me').set(as(fx.tokens.agentA))
    assert.equal(me.body.data.user.workspace, 'Acme Support')
  })

  test('bad values are refused with 400 and nothing is saved', async () => {
    const bad = [
      settingsBody({ value: 5, unit: 'minutes' }),
      settingsBody({ value: 1000, unit: 'days' }),
      settingsBody({ value: 1.5 }),
      settingsBody({ value: 0 }),
      settingsBody({ unit: 'weeks' }),
      settingsBody({ message: 'x'.repeat(1001) }),
      settingsBody({}, { language: 'xx' }),
      settingsBody({}, { name: 'A' }),
      settingsBody({}, { name: '' }),
      { name: 'Acme', language: 'en' },
    ]
    for (const body of bad) assert.equal((await save(body)).status, 400, JSON.stringify(body))
    const res = await api().get('/v1/workspace').set(as(fx.tokens.admin))
    assert.equal(res.body.data.settings.autoResolve.enabled, false)
  })

  test('the shortest and longest periods are accepted', async () => {
    assert.equal((await save(settingsBody({ value: 10, unit: 'minutes' }))).status, 200)
    assert.equal((await save(settingsBody({ value: 999, unit: 'days' }))).status, 200)
  })
})

describe('auto-resolve', () => {
  test('closes inactive chats with the closing message; the visitor gets it live with the rating prompt', async () => {
    await save(settingsBody())
    await ageConversation(fx.ids.queue, 2 * HOUR)
    const visitor = io(ctx.baseUrl, { auth: { visitorToken: ctx.helper.generateVisitorToken(fx.ids.queue) }, transports: ['websocket'] })
    const events = []
    visitor.onAny((event, payload) => events.push([event, payload]))
    await new Promise((resolve) => visitor.on('connect', resolve))
    try {
      assert.equal(await runAutoResolve(), 1)
      const saved = await ctx.models.Conversation.findById(fx.ids.queue)
      assert.equal(saved.status, 'resolved')
      assert.ok(saved.resolvedAt)
      const closing = (await ctx.messagesOf(fx.ids.queue)).at(-1)
      assert.equal(closing.sender, 'bot')
      assert.equal(closing.source, 'auto-resolve')
      assert.equal(closing.text, 'Closing this chat. Reply any time to reopen it.')
      await new Promise((resolve) => setTimeout(resolve, 200))
      const message = events.find(([event]) => event === 'widget:message')
      const status = events.find(([event]) => event === 'widget:status')
      assert.equal(message?.[1].text, 'Closing this chat. Reply any time to reopen it.')
      assert.deepEqual(status?.[1], { status: 'resolved', canRate: true })
    } finally {
      visitor.close()
    }
    for (const id of [fx.ids.ofA, fx.ids.ofB, fx.ids.named, fx.ids.ofAdmin]) {
      assert.equal((await ctx.models.Conversation.findById(id)).status, 'open', 'recent chats left open')
    }
  })

  test('agents see the resolved conversation live', async () => {
    await save(settingsBody())
    await ageConversation(fx.ids.ofA, 2 * HOUR)
    const agent = io(ctx.baseUrl, { auth: { token: fx.tokens.agentA }, transports: ['websocket'] })
    const upserts = []
    agent.on('conversation:upsert', ({ conversation }) => upserts.push(conversation))
    await new Promise((resolve) => agent.on('connect', resolve))
    try {
      await runAutoResolve()
      await new Promise((resolve) => setTimeout(resolve, 200))
      const pushed = upserts.find((conversation) => conversation.id === fx.ids.ofA)
      assert.equal(pushed?.status, 'resolved')
      assert.equal(pushed.lastMessage.sender, 'bot')
    } finally {
      agent.close()
    }
  })

  test('"ignore waiting" keeps chats whose customer wrote last; answered ones still close', async () => {
    await save(settingsBody({ ignoreWaiting: true }))
    await ageConversation(fx.ids.queue, 2 * HOUR)
    await ageConversation(fx.ids.ofA, 2 * HOUR, { answered: true })
    assert.equal(await runAutoResolve(), 1)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.queue)).status, 'open')
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).status, 'resolved')
  })

  test('private notes do not count as a team reply for "ignore waiting"', async () => {
    await save(settingsBody({ ignoreWaiting: true }))
    await ctx.seedMessage(fx.ids.queue, { sender: 'agent', text: 'note', isPrivate: true })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.queue }, { $set: { lastMessageAt: new Date(Date.now() - 2 * HOUR) } })
    assert.equal(await runAutoResolve(), 0)
  })

  test('without a closing message it only resolves; when off it does nothing', async () => {
    await ageConversation(fx.ids.queue, 2 * HOUR)
    assert.equal(await runAutoResolve(), 0, 'off by default')
    await save(settingsBody({ enabled: false }))
    assert.equal(await runAutoResolve(), 0)
    await save(settingsBody({ message: '' }))
    assert.equal(await runAutoResolve(), 1)
    const saved = await ctx.models.Conversation.findById(fx.ids.queue)
    assert.equal(saved.status, 'resolved')
    assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids.queue }), 1, 'no message added')
  })

  test('pending chats close too; resolved ones and chats inside the period are left alone', async () => {
    await save(settingsBody({ value: 3, unit: 'hours' }))
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'pending', lastMessageAt: new Date(Date.now() - 4 * HOUR) })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { status: 'resolved', lastMessageAt: new Date(Date.now() - 4 * HOUR) })
    await ageConversation(fx.ids.queue, 2 * HOUR)
    assert.equal(await runAutoResolve(), 1)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).status, 'resolved')
    assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids.ofB }), 1, 'already-resolved chat untouched')
    assert.equal((await ctx.models.Conversation.findById(fx.ids.queue)).status, 'open')
  })
})

describe('deleting the workspace', () => {
  const remove = (body, token = fx.tokens.admin) => api().post('/v1/workspace/delete').set(as(token)).send(body)

  test('a wrong workspace name or password deletes nothing (and does not sign the admin out)', async () => {
    await save(settingsBody())
    const wrongName = await remove({ confirmName: 'Acme', password: 'Test@12345' })
    assert.equal(wrongName.status, 400)
    const wrongPassword = await remove({ confirmName: 'Acme Support', password: 'Wrong@12345' })
    assert.equal(wrongPassword.status, 400)
    assert.equal(await ctx.models.Conversation.countDocuments(), 5)
    assert.equal(await ctx.models.User.countDocuments(), 5)
  })

  test('removes all data and every other account, keeps the admin signed in, resets the settings', async () => {
    await save(settingsBody())
    await QuickReply.create({ shortcut: 'hello', text: 'Hi there' })
    const agent = io(ctx.baseUrl, { auth: { token: fx.tokens.agentA }, transports: ['websocket'] })
    await new Promise((resolve) => agent.on('connect', resolve))
    const kicked = new Promise((resolve) => agent.on('disconnect', resolve))
    try {
      const res = await remove({ confirmName: 'Acme Support', password: 'Test@12345' })
      assert.equal(res.status, 200, res.body.message)
      assert.deepEqual(res.body.data, { conversations: 5, contacts: 5, accounts: 4 })
      assert.equal(await kicked, 'io server disconnect', 'agent socket closed')
    } finally {
      agent.close()
    }
    assert.equal(await ctx.models.Conversation.countDocuments(), 0)
    assert.equal(await ctx.models.Contact.countDocuments(), 0)
    assert.equal(await QuickReply.countDocuments(), 0)
    const users = await ctx.models.User.find()
    assert.deepEqual(users.map((user) => user.email), ['admin@test.io'])
    assert.equal((await api().get('/v1/auth/me').set(as(fx.tokens.admin))).status, 200, 'admin session still valid')
    const login = await api().post('/v1/auth/admin/login').send({ email: 'admin@test.io', password: 'Test@12345' })
    assert.equal(login.status, 200)
    const settings = (await api().get('/v1/workspace').set(as(fx.tokens.admin))).body.data.settings
    assert.equal(settings.autoResolve.enabled, false)
    assert.equal(settings.name, 'Vartiq')
  })
})
