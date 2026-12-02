// Tests for an agent's online / busy / offline switch: saving it, the team presence snapshot every signed-in dashboard
// receives (`team:presence`), and automatic assignment skipping agents who are busy or offline. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { io as connect } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let assignment
const open = []

before(async () => {
  ctx = await startTestServer()
  assignment = await ctx.load('services/assignmentService.js')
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
const setAvailability = (key, availability) => api().put('/v1/profile/availability').set(as(fx.tokens[key])).send({ availability })

/** Connects a teammate's inbox socket (an agent is then online). */
const goOnline = (key) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth: { token: fx.tokens[key] }, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })

/** Resolves with the first `team:presence` snapshot whose entry for `key` satisfies `match`. */
const snapshotWhere = (socket, key, match, ms = 3000) =>
  new Promise((resolve, reject) => {
    const id = String(fx.users[key]._id)
    const timer = setTimeout(() => {
      socket.off('team:presence', onSnapshot)
      reject(new Error(`no team:presence snapshot matched for ${key}`))
    }, ms)
    function onSnapshot({ members }) {
      const entry = members.find((member) => member.id === id)
      if (!entry || !match(entry)) return
      clearTimeout(timer)
      socket.off('team:presence', onSnapshot)
      resolve(entry)
    }
    socket.on('team:presence', onSnapshot)
  })

describe('saving availability', () => {
  test('an agent starts online, can change it, and the session says so', async () => {
    const before = await api().get('/v1/profile').set(as(fx.tokens.agentA))
    assert.equal(before.body.data.availability, 'online')
    for (const availability of ['busy', 'offline', 'online']) {
      const res = await setAvailability('agentA', availability)
      assert.equal(res.status, 200)
      assert.equal(res.body.data.availability, availability)
    }
    await setAvailability('agentA', 'busy')
    assert.equal((await api().get('/v1/profile').set(as(fx.tokens.agentA))).body.data.availability, 'busy')
  })

  test('only the three known values are accepted, and someone else cannot be changed through the body', async () => {
    assert.equal((await setAvailability('agentA', 'away')).status, 400)
    assert.equal((await api().put('/v1/profile/availability').set(as(fx.tokens.agentA)).send({})).status, 400)
    await api().put('/v1/profile/availability').set(as(fx.tokens.agentA)).send({ availability: 'busy', userId: String(fx.users.agentB._id) })
    assert.equal((await ctx.models.User.findById(fx.users.agentB._id)).availability, 'online')
  })
})

/** Resolves every open conversation of an agent, so they have no chat and show online (not busy) when connected. */
const makeIdle = (key) => ctx.models.Conversation.updateMany({ assignee: fx.users[key]._id }, { status: 'resolved' })
const setStatus = (key, conversationId, status) =>
  api().post('/v1/conversations/status').set(as(fx.tokens[key])).send({ conversationId: String(conversationId), status })

describe('team presence snapshot', () => {
  test('an agent is offline until their inbox opens, then shows what they chose; closing the inbox shows offline again', async () => {
    await makeIdle('agentA')
    const admin = await goOnline('admin')
    const offline = await snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'offline')
    assert.equal(offline.availability, 'online')

    const agentSocket = await goOnline('agentA')
    assert.equal((await snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'online')).availability, 'online')

    const busy = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'busy')
    assert.equal((await setAvailability('agentA', 'busy')).status, 200)
    assert.equal((await busy).availability, 'busy')

    const gone = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'offline')
    agentSocket.disconnect()
    // Closing the inbox does not forget the choice: it is offline now, and busy again when they come back.
    assert.equal((await gone).availability, 'busy')
  })

  test('the snapshot lists agents only, never admins', async () => {
    const admin = await goOnline('admin')
    const members = await new Promise((resolve) => admin.once('team:presence', ({ members: list }) => resolve(list)))
    const ids = new Set(members.map((member) => member.id))
    assert.ok(ids.has(String(fx.users.agentA._id)))
    assert.ok(!ids.has(String(fx.users.admin._id)))
  })
})

describe('busy follows the work', () => {
  test('online while the agent has no chat, busy while they have one, online again when it ends', async () => {
    await makeIdle('agentA')
    const admin = await goOnline('admin')
    await goOnline('agentA')
    const idle = await snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'online')
    assert.equal(idle.availability, 'online')

    // A conversation becomes theirs (here: reopened): they are in a chat.
    const busy = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'busy')
    assert.equal((await setStatus('agentA', fx.ids.ofA, 'open')).status, 200)
    assert.equal((await busy).availability, 'online', 'the choice stays online; only what the team sees changes')

    // Resolving it frees them again.
    const free = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'online')
    assert.equal((await setStatus('agentA', fx.ids.ofA, 'resolved')).status, 200)
    await free
  })

  test('an agent who is handed a conversation turns busy, and online again when it is handed away', async () => {
    await makeIdle('agentA')
    const admin = await goOnline('admin')
    await goOnline('agentA')
    await snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'online')
    await ctx.models.Conversation.updateOne({ _id: fx.ids.queue }, { status: 'open' })

    const busy = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'busy')
    const assign = (assigneeId) =>
      api().post('/v1/conversations/assign').set(as(fx.tokens.admin)).send({ conversationId: String(fx.ids.queue), assigneeId: String(assigneeId) })
    assert.equal((await assign(fx.users.agentA._id)).status, 200)
    await busy

    // The agent who receives it must be connected to the inbox.
    await goOnline('agentB')
    const free = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'online')
    assert.equal((await assign(fx.users.agentB._id)).status, 200)
    await free
  })

  test('a chosen Busy stays busy with no chat, and a chosen Offline stays offline with chats', async () => {
    await makeIdle('agentA')
    const admin = await goOnline('admin')
    await goOnline('agentA')
    await snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'online')

    const manualBusy = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'busy')
    await setAvailability('agentA', 'busy')
    await manualBusy

    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'open' })
    const offline = snapshotWhere(admin, 'agentA', (entry) => entry.presence === 'offline')
    await setAvailability('agentA', 'offline')
    assert.equal((await offline).availability, 'offline')
  })

  test('each entry carries the agent\'s open conversations and their limit, so dashboards can show "1 / 10"', async () => {
    const admin = await goOnline('admin')
    await goOnline('agentA')
    const entry = await snapshotWhere(admin, 'agentA', (item) => item.presence !== 'offline')
    assert.equal(entry.open, 1, 'agent A holds one open conversation')
    assert.equal(entry.limit, 10, 'the workspace default')

    // Their own limit replaces the workspace limit; changing it shows with the next snapshot.
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { maxActiveConversations: 3 })
    const changed = snapshotWhere(admin, 'agentA', (item) => item.limit === 3)
    await setAvailability('agentA', 'busy')
    assert.equal((await changed).open, 1)
  })

  test('a connected agent with open chats is busy from the first snapshot', async () => {
    // Agent A starts with an open conversation (fixtures).
    const admin = await goOnline('admin')
    await goOnline('agentA')
    const entry = await snapshotWhere(admin, 'agentA', (item) => item.presence !== 'offline')
    assert.equal(entry.presence, 'busy')
    assert.equal(entry.availability, 'online')
  })
})

describe('automatic assignment', () => {
  test('a busy or offline agent is skipped even though they are connected', async () => {
    await goOnline('agentB')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentB._id))

    await setAvailability('agentB', 'busy')
    assert.equal(await assignment.pickAgent(), null)

    await setAvailability('agentB', 'offline')
    assert.equal(await assignment.pickAgent(), null)

    await setAvailability('agentB', 'online')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentB._id))
  })

  test('accounts from before availability existed still count as online', async () => {
    await ctx.models.User.collection.updateOne({ _id: fx.users.agentB._id }, { $unset: { availability: '' } })
    await goOnline('agentB')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentB._id))
  })
})
