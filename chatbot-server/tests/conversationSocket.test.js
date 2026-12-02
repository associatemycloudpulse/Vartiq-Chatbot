// Socket.IO tests: live inbox updates only reach agents allowed to see the conversation, room joins are// permission-checked, a hand-over removes the conversation from the previous agent, visitors still get// public replies (never private notes), socket message actions follow the REST access rules, and a socket// ends with its session. Run with `npm test`.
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

/** Connects with the given auth and resolves once connected (rejects on connect_error). */
const socketFor = (auth) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })

/**
 * Records every event a socket receives, so tests can assert on what did (and did not) arrive. The team-wide
 * `team:presence` push (sent whenever anyone connects or leaves) and the bell's `notification:*` pushes (tested in
 * tests/notifications.test.js) are not about conversations and are left out.
 */
const record = (socket) => {
  const events = []
  socket.onAny((event, payload) => event !== 'team:presence' && !event.startsWith('notification:') && events.push({ event, payload }))
  return events
}

/** Gives in-flight socket frames time to arrive before asserting on "nothing received". */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

const upsertIds = (events) => events.filter((e) => e.event === 'conversation:upsert').map((e) => e.payload.conversation.id)

const emitWithAck = (socket, event, arg) => new Promise((resolve) => socket.emit(event, arg, resolve))

describe('socket authentication', () => {
  test('public users, inactive agents and bad tokens cannot open an inbox socket', async () => {
    for (const auth of [{ token: fx.tokens.publicUser }, { token: fx.tokens.inactiveAgent }, { token: 'garbage' }, {}]) {
      await assert.rejects(socketFor(auth), /unauthorized/)
    }
  })
})

describe('conversation:upsert is filtered per agent', () => {
  test('activity on agent B\'s conversation reaches B and the admin only', async () => {
    const [admin, a, b] = await Promise.all([fx.tokens.admin, fx.tokens.agentA, fx.tokens.agentB].map((token) => socketFor({ token })))
    const [adminEvents, aEvents, bEvents] = [admin, a, b].map(record)

    const res = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentB)).send({ conversationId: fx.ids.ofB, text: 'Hi' })
    assert.equal(res.status, 201)
    await settle()

    assert.deepEqual(upsertIds(adminEvents), [fx.ids.ofB])
    assert.deepEqual(upsertIds(bEvents), [fx.ids.ofB])
    assert.deepEqual(aEvents, [])
  })

  test('a new website chat reaches every agent with queue access, flagged notify', async () => {
    const [admin, a, b] = await Promise.all([fx.tokens.admin, fx.tokens.agentA, fx.tokens.agentB].map((token) => socketFor({ token })))
    const all = [admin, a, b].map(record)

    const res = await api().post('/v1/widget/chat/start').send({ name: 'Nia', email: 'nia@customer.io', text: 'Need help' })
    assert.equal(res.status, 201)
    await settle()

    for (const events of all) {
      assert.deepEqual(upsertIds(events), [res.body.data.conversation.id])
      assert.equal(events[0].payload.notify, true)
    }
  })

  test('private notes on an agent\'s conversation are not pushed to other agents', async () => {
    const [a, b] = await Promise.all([fx.tokens.agentA, fx.tokens.agentB].map((token) => socketFor({ token })))
    const [aEvents, bEvents] = [a, b].map(record)
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'secret', isPrivate: true })
    await settle()
    assert.deepEqual(upsertIds(aEvents), [fx.ids.ofA])
    assert.deepEqual(bEvents, [])
  })
})

describe('reassignment over the socket', () => {
  test('hand-over: previous agent gets conversation:remove, new agent gets the upsert, others nothing', async () => {
    const [a, b] = await Promise.all([fx.tokens.agentA, fx.tokens.agentB].map((token) => socketFor({ token })))
    const [aEvents, bEvents] = [a, b].map(record)

    const res = await api().post('/v1/conversations/assign').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, assigneeId: fx.users.agentB.id })
    assert.equal(res.status, 200)
    await settle()

    assert.deepEqual(aEvents, [{ event: 'conversation:remove', payload: { id: fx.ids.ofA } }])
    assert.deepEqual(upsertIds(bEvents), [fx.ids.ofA])
    assert.equal(bEvents[0].payload.conversation.assignee, 'me')
  })

  test('claiming from the queue removes it from the other agents\' live inbox', async () => {
    const [a, b] = await Promise.all([fx.tokens.agentA, fx.tokens.agentB].map((token) => socketFor({ token })))
    const [aEvents, bEvents] = [a, b].map(record)

    await api().post('/v1/conversations/assign').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.queue, assigneeId: fx.users.agentA.id })
    await settle()

    assert.deepEqual(upsertIds(aEvents), [fx.ids.queue])
    assert.deepEqual(bEvents, [{ event: 'conversation:remove', payload: { id: fx.ids.queue } }])
  })
})

describe('conversation rooms', () => {
  test('agents may join only rooms of conversations they can access', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    assert.deepEqual(await emitWithAck(a, 'conversation:join', fx.ids.ofA), { ok: true })
    assert.deepEqual(await emitWithAck(a, 'conversation:join', fx.ids.queue), { ok: true })
    for (const id of [fx.ids.ofB, fx.ids.ofAdmin, fx.ids.named, '0123456789abcdef01234567', 'bad', { $ne: null }, null]) {
      assert.deepEqual(await emitWithAck(a, 'conversation:join', id), { ok: false, error: 'not_found' }, JSON.stringify(id))
    }
    const admin = await socketFor({ token: fx.tokens.admin })
    assert.deepEqual(await emitWithAck(admin, 'conversation:join', fx.ids.ofB), { ok: true })
  })

  test('visitors cannot join other rooms and only get public replies on their own', async () => {
    const visitorToken = ctx.helper.generateVisitorToken(fx.ids.ofA)
    const visitor = await socketFor({ visitorToken })
    const events = record(visitor)
    // Visitor sockets have no join handler at all, so the request is never acknowledged.
    await assert.rejects(visitor.timeout(200).emitWithAck('conversation:join', fx.ids.ofB))

    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'note', isPrivate: true })
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'Hello!' })
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentB)).send({ conversationId: fx.ids.ofB, text: 'Other chat' })
    await api().post('/v1/conversations/status').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, status: 'resolved' })
    await settle()

    assert.deepEqual(
      events.map(({ event, payload }) => [event, payload.text ?? payload.status]),
      [
        ['widget:message', 'Hello!'],
        ['widget:status', 'resolved'],
      ],
    )
    assert.equal(events[0].payload.authorId, undefined)
    assert.equal(events[0].payload.isPrivate, undefined)
  })

  test('an agent who hands a conversation over is taken out of its room', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    assert.deepEqual(await emitWithAck(a, 'conversation:join', fx.ids.ofA), { ok: true })
    // The agent who receives it must be connected to the inbox, or the hand-over is refused.
    await socketFor({ token: fx.tokens.agentB })
    const handOver = await api().post('/v1/conversations/assign').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, assigneeId: fx.users.agentB.id })
    assert.equal(handOver.status, 200, handOver.body.message)
    await settle()
    const events = record(a)

    const visitorToken = ctx.helper.generateVisitorToken(fx.ids.ofA)
    await api().post('/v1/widget/chat/messages').set('X-Visitor-Token', visitorToken).send({ text: 'Still there?' })
    await settle()
    assert.deepEqual(events, [])
  })
})

describe('message actions over the socket', () => {
  test('a reply is saved, acknowledged like the REST response and pushed to both sides', async () => {
    const [a, b, admin] = await Promise.all([fx.tokens.agentA, fx.tokens.agentB, fx.tokens.admin].map((token) => socketFor({ token })))
    const visitor = await socketFor({ visitorToken: ctx.helper.generateVisitorToken(fx.ids.ofA) })
    const [bEvents, adminEvents, visitorEvents] = [b, admin, visitor].map(record)

    const ack = await emitWithAck(a, 'conversation:send-message', { conversationId: fx.ids.ofA, text: 'On it!' })
    assert.equal(ack.ok, true)
    assert.equal(ack.data.conversationId, fx.ids.ofA)
    assert.equal(ack.data.message.text, 'On it!')
    assert.equal(ack.data.message.author, 'You')
    await settle()

    const saved = await ctx.models.Conversation.findById(fx.ids.ofA)
    const savedMessage = (await ctx.messagesOf(fx.ids.ofA)).at(-1)
    assert.equal(savedMessage.text, 'On it!')
    assert.equal(String(savedMessage.authorId), fx.users.agentA.id)
    assert.equal(saved.lastMessage.text, 'On it!')
    assert.equal(saved.messageCount, 2)
    assert.deepEqual(upsertIds(adminEvents), [fx.ids.ofA])
    assert.equal(adminEvents[0].payload.message.author, 'Agent A')
    assert.equal(adminEvents[0].payload.conversation.messages, undefined, 'the push carries the new message, not the thread')
    assert.deepEqual(bEvents, [])
    assert.deepEqual(visitorEvents.map((e) => [e.event, e.payload.text]), [['widget:message', 'On it!']])
  })

  test('private notes sent over the socket never reach the visitor', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    const visitor = await socketFor({ visitorToken: ctx.helper.generateVisitorToken(fx.ids.ofA) })
    const visitorEvents = record(visitor)
    const ack = await emitWithAck(a, 'conversation:send-message', { conversationId: fx.ids.ofA, text: 'internal', isPrivate: true })
    assert.equal(ack.ok, true)
    assert.equal(ack.data.message.isPrivate, true)
    await settle()
    assert.deepEqual(visitorEvents, [])
  })

  test('the same access rules as the REST API: foreign conversations look missing, bad input is rejected', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    for (const key of ['ofB', 'ofAdmin', 'named']) {
      const ack = await emitWithAck(a, 'conversation:send-message', { conversationId: fx.ids[key], text: 'sneaky' })
      assert.equal(ack.ok, false, key)
      assert.equal(ack.error, 'not_found', key)
      assert.equal(typeof ack.message, 'string')
      assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids[key] }), 1, key)
    }
    for (const payload of [{ conversationId: { $ne: null }, text: 'x' }, { conversationId: fx.ids.ofA, text: '   ' }, { conversationId: fx.ids.ofA, text: 'x'.repeat(4001) }, null, 'text']) {
      const ack = await emitWithAck(a, 'conversation:send-message', payload)
      assert.equal(ack.error, 'invalid', JSON.stringify(payload))
    }
    // The queue is in an agent's scope, so a reply there is allowed.
    assert.equal((await emitWithAck(a, 'conversation:send-message', { conversationId: fx.ids.queue, text: 'Hi' })).ok, true)
  })

  test('conversation:read clears the unread count of an accessible conversation only', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    assert.equal((await emitWithAck(a, 'conversation:read', { conversationId: fx.ids.ofA })).ok, true)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).unread, 0)
    assert.equal((await emitWithAck(a, 'conversation:read', { conversationId: fx.ids.ofB })).error, 'not_found')
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofB)).unread, 1)
  })

  test('visitor sockets have no message actions', async () => {
    const visitor = await socketFor({ visitorToken: ctx.helper.generateVisitorToken(fx.ids.ofA) })
    await assert.rejects(visitor.timeout(200).emitWithAck('conversation:send-message', { conversationId: fx.ids.ofA, text: 'x' }))
    await assert.rejects(visitor.timeout(200).emitWithAck('conversation:read', { conversationId: fx.ids.ofA }))
    assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids.ofA }), 1)
  })

  test('agents viewing a conversation get visitor activity as conversation:upsert, never as widget events', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    assert.deepEqual(await emitWithAck(a, 'conversation:join', fx.ids.ofA), { ok: true })
    await settle()
    const events = record(a)
    const visitorToken = ctx.helper.generateVisitorToken(fx.ids.ofA)
    await api().post('/v1/widget/chat/messages').set('X-Visitor-Token', visitorToken).send({ text: 'Hello?' })
    await settle()
    assert.deepEqual(events.map((e) => e.event), ['conversation:upsert'])
    assert.equal(events[0].payload.message.text, 'Hello?')
    assert.equal(events[0].payload.conversation.lastMessage.text, 'Hello?')
  })
})

describe('socket session', () => {
  test('an account deactivated behind the socket\'s back is refused on its next action and disconnected', async () => {
    const a = await socketFor({ token: fx.tokens.agentA })
    const closed = new Promise((resolve) => a.once('disconnect', resolve))
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { status: 'inactive' })
    const ack = await emitWithAck(a, 'conversation:send-message', { conversationId: fx.ids.ofA, text: 'still here?' })
    assert.equal(ack.error, 'unauthorized')
    assert.equal(await closed, 'io server disconnect')
    assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids.ofA }), 1)
  })

  test('the socket is closed when its JWT expires', async () => {
    const token = jwt.sign({ id: fx.users.agentA.id }, process.env.JWT_SECRET, { expiresIn: 2 })
    const a = await socketFor({ token })
    const reason = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket stayed open after the token expired')), 4000)
      a.once('disconnect', (why) => {
        clearTimeout(timer)
        resolve(why)
      })
    })
    assert.equal(reason, 'io server disconnect')
    await assert.rejects(socketFor({ token }), /unauthorized/)
  })
})
