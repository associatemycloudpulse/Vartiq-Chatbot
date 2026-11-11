// Socket tests for live presence: who is viewing / typing in a conversation (agents only), "the team is typing"
// for the visitor (public replies only, no names), "the visitor is typing" for the agents viewing it, and the
// rating prompt pushed to the visitor on resolve. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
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

/** Connects with the given auth and resolves once connected. */
const socketFor = (auth) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
const agent = (key) => socketFor({ token: fx.tokens[key] })
const visitorOf = (key) => socketFor({ visitorToken: ctx.helper.generateVisitorToken(fx.ids[key]) })

/** Records every event a socket receives, except the team-wide `team:presence` push (not about conversations). */
const record = (socket) => {
  const events = []
  socket.onAny((event, payload) => event !== 'team:presence' && events.push({ event, payload }))
  return events
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))
const join = (socket, id) => socket.timeout(1000).emitWithAck('conversation:join', id)
/** Latest `conversation:presence` payload as [name, typing] pairs, sorted by name. */
const lastPresence = (events) => {
  const payload = events.filter((e) => e.event === 'conversation:presence').at(-1)?.payload
  return payload && payload.viewers.map(({ name, typing }) => [name, typing]).sort()
}
const only = (events, name) => events.filter((e) => e.event === name).map((e) => e.payload)

describe('who is viewing and typing', () => {
  test('teammates in the same conversation see each other, typing mode included; leaving updates it', async () => {
    const [a, admin] = await Promise.all([agent('agentA'), agent('admin')])
    const [aEvents, adminEvents] = [a, admin].map(record)

    await join(a, fx.ids.ofA)
    await join(admin, fx.ids.ofA)
    await settle()
    assert.deepEqual(lastPresence(aEvents), [['Admin', null], ['Agent A', null]])

    a.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: true, isPrivate: true })
    await settle()
    assert.deepEqual(lastPresence(adminEvents), [['Admin', null], ['Agent A', 'note']])

    a.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: true })
    await settle()
    assert.deepEqual(lastPresence(adminEvents), [['Admin', null], ['Agent A', 'reply']])

    await a.timeout(1000).emitWithAck('conversation:leave', fx.ids.ofA)
    await settle()
    assert.deepEqual(lastPresence(adminEvents), [['Admin', null]])
  })

  test('disconnecting removes the teammate from presence', async () => {
    const [a, admin] = await Promise.all([agent('agentA'), agent('admin')])
    const adminEvents = record(admin)
    await join(a, fx.ids.ofA)
    await join(admin, fx.ids.ofA)
    a.disconnect()
    await settle()
    assert.deepEqual(lastPresence(adminEvents), [['Admin', null]])
  })

  test('switching to another conversation leaves the previous one', async () => {
    const [a, admin] = await Promise.all([agent('agentA'), agent('admin')])
    const adminEvents = record(admin)
    await join(admin, fx.ids.ofA)
    await join(a, fx.ids.ofA)
    await join(a, fx.ids.queue)
    await settle()
    assert.deepEqual(lastPresence(adminEvents), [['Admin', null]])
  })

  test('typing for a conversation the agent has not joined (or cannot access) is ignored', async () => {
    const [a, b] = await Promise.all([agent('agentA'), agent('agentB')])
    const aEvents = record(a)
    await join(a, fx.ids.ofA)
    assert.deepEqual(await join(b, fx.ids.ofA), { ok: false, error: 'not_found' })
    await settle()
    aEvents.length = 0
    b.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: true })
    b.emit('conversation:typing', { conversationId: { $ne: null }, typing: true })
    b.emit('conversation:typing', null)
    await settle()
    assert.deepEqual(aEvents, [])
  })

  test('presence is never sent to the visitor; they only get a nameless typing flag for public replies', async () => {
    const [a, guest] = await Promise.all([agent('agentA'), visitorOf('ofA')])
    const guestEvents = record(guest)
    await join(a, fx.ids.ofA)
    a.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: true, isPrivate: true })
    await settle()
    a.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: true })
    await settle()
    a.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: false })
    await settle()

    assert.deepEqual(only(guestEvents, 'conversation:presence'), [])
    assert.deepEqual(only(guestEvents, 'widget:typing').map((p) => p.typing), [false, false, true, false])
    assert.ok(only(guestEvents, 'widget:typing').every((payload) => Object.keys(payload).join() === 'typing'))
  })

  test('the visitor\'s typing reaches only the agents viewing that conversation', async () => {
    const [a, b, guest] = await Promise.all([agent('agentA'), agent('agentB'), visitorOf('ofA')])
    const [aEvents, bEvents] = [a, b].map(record)
    await join(a, fx.ids.ofA)
    await join(b, fx.ids.ofB)
    guest.emit('visitor:typing', true)
    guest.emit('visitor:typing', true)
    guest.emit('visitor:typing', false)
    await settle()
    assert.deepEqual(only(aEvents, 'conversation:visitor-typing'), [
      { conversationId: fx.ids.ofA, typing: true },
      { conversationId: fx.ids.ofA, typing: false },
    ])
    assert.deepEqual(only(bEvents, 'conversation:visitor-typing'), [])
  })

  test('typing floods are rate limited, and a visitor leaving always clears their typing state', async () => {
    const [a, guest] = await Promise.all([agent('agentA'), visitorOf('ofA')])
    const aEvents = record(a)
    await join(a, fx.ids.ofA)
    for (let i = 0; i < 50; i += 1) guest.emit('visitor:typing', i % 2 === 0)
    await settle()
    const forwarded = only(aEvents, 'conversation:visitor-typing')
    assert.ok(forwarded.length <= 8, `forwarded ${forwarded.length}`)
    assert.ok(forwarded.length >= 1)

    // Still inside the same second: the limit is used up, but disconnecting must still clear "typing".
    guest.emit('visitor:typing', true)
    await settle()
    const before = only(aEvents, 'conversation:visitor-typing').length
    guest.disconnect()
    await settle()
    const after = only(aEvents, 'conversation:visitor-typing')
    assert.equal(after.at(-1).typing, false)
    assert.ok(after.length <= before + 1)
  })

  test('a teammate who loses access is dropped from presence', async () => {
    const [a, admin] = await Promise.all([agent('agentA'), agent('admin')])
    const adminEvents = record(admin)
    await join(admin, fx.ids.ofA)
    await join(a, fx.ids.ofA)
    // The agent who receives it must be connected to the inbox, or the hand-over is refused.
    await agent('agentB')
    const handOver = await request(ctx.baseUrl)
      .post('/v1/conversations/assign')
      .set({ Authorization: `Bearer ${fx.tokens.admin}` })
      .send({ conversationId: fx.ids.ofA, assigneeId: fx.users.agentB.id })
    assert.equal(handOver.status, 200, handOver.body.message)
    await settle()
    assert.deepEqual(lastPresence(adminEvents), [['Admin', null]])
  })
})

describe('rating prompt', () => {
  test('resolving tells the visitor they can rate; reopening withdraws it', async () => {
    const guest = await visitorOf('ofA')
    const events = record(guest)
    const auth = { Authorization: `Bearer ${fx.tokens.agentA}` }
    await request(ctx.baseUrl).post('/v1/conversations/status').set(auth).send({ conversationId: fx.ids.ofA, status: 'resolved' })
    await request(ctx.baseUrl).post('/v1/conversations/status').set(auth).send({ conversationId: fx.ids.ofA, status: 'open' })
    await settle()
    assert.deepEqual(only(events, 'widget:status'), [
      { status: 'resolved', canRate: true },
      { status: 'open', canRate: false },
    ])
  })
})
