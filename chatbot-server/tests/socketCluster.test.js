// Socket tests for several API processes linked by the Redis adapter: a second copy of socket/index.js on its own
// HTTP server plays the second process, and a third copy plays worker.js with the Redis emitter. They share an
// in-memory pub/sub (createFakeRedis below), not a real Redis. Checks that conversation pushes (per-agent access
// and "me" / "You"), visitor events, presence, reassignment clean-up and disconnects reach clients on either process.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { EventEmitter } from 'events'
import http from 'http'
import path from 'path'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'url'
import request from 'supertest'
import { io as connect } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

/**
 * In-memory stand-in for Redis pub/sub, enough for the Socket.IO Redis adapter and emitter (publish, subscribe,
 * psubscribe with a trailing "*", PUBSUB NUMSUB, quit). `client()` opens one ioredis-shaped connection on the shared
 * bus; `pair()` gives an adapter its pub + sub. It is not Redis: the real-server path still needs a live Redis.
 */
const createFakeRedis = () => {
  const clients = new Set()
  const client = () => {
    const conn = new EventEmitter()
    const channels = new Set()
    const patterns = new Set()
    conn.status = 'ready'
    conn.publish = async (channel, message) => {
      const payload = Buffer.from(message)
      // Delivered later, in publish order, like messages coming back from a server.
      setImmediate(() => clients.forEach((other) => other.deliver(channel, payload)))
      return clients.size
    }
    conn.deliver = (channel, payload) => {
      if (channels.has(channel)) conn.emit('messageBuffer', Buffer.from(channel), payload)
      for (const pattern of patterns) {
        if (channel.startsWith(pattern.slice(0, -1))) conn.emit('pmessageBuffer', Buffer.from(pattern), Buffer.from(channel), payload)
      }
    }
    conn.subscribe = async (...names) => names.flat().forEach((name) => channels.add(name))
    conn.unsubscribe = async (...names) => names.flat().forEach((name) => channels.delete(name))
    conn.psubscribe = async (...names) => names.flat().forEach((name) => patterns.add(name))
    conn.punsubscribe = async (...names) => names.flat().forEach((name) => patterns.delete(name))
    conn.send_command = (command, [arg, channel], callback) => {
      if (command !== 'PUBSUB' || arg !== 'NUMSUB') return callback(new Error(`unsupported: ${command} ${arg}`))
      const count = [...clients].filter((other) => other.subscribed(channel)).length
      setImmediate(() => callback(null, [channel, count]))
    }
    conn.subscribed = (channel) => channels.has(channel)
    conn.quit = async () => {
      clients.delete(conn)
      conn.status = 'end'
    }
    conn.disconnect = () => conn.quit()
    clients.add(conn)
    return conn
  }
  return { client, pair: () => ({ pub: client(), sub: client() }) }
}

const socketModule = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'socket', 'index.js')).href

let ctx
let fx
let peer
let worker
let peerServer
let peerUrl
const open = []

before(async () => {
  const redis = createFakeRedis()
  ctx = await startTestServer({ socketRedis: redis.pair() })
  // A query string gives a separate module instance: its own Socket.IO server, like another process.
  peer = await import(`${socketModule}?process=peer`)
  peerServer = http.createServer()
  peer.initSocket(peerServer, () => true, redis.pair())
  await new Promise((resolve) => peerServer.listen(0, '127.0.0.1', resolve))
  peerUrl = `http://127.0.0.1:${peerServer.address().port}`
  worker = await import(`${socketModule}?process=worker`)
  worker.initSocketEmitter(redis.client())
})
after(async () => {
  await Promise.all([peer, worker].map((copy) => copy?.closeSocket()))
  if (peerServer) {
    const closed = new Promise((resolve) => peerServer.close(resolve))
    peerServer.closeAllConnections()
    await closed
  }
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

/** Connects to `url` with the given auth and resolves once connected. */
const socketAt = (url, auth) =>
  new Promise((resolve, reject) => {
    const socket = connect(url, { auth, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
const agentOn = (url, key) => socketAt(url, { token: fx.tokens[key] })
const visitorOn = (url, key) => socketAt(url, { visitorToken: ctx.helper.generateVisitorToken(fx.ids[key]) })

/** Records every event a socket receives, except the team-wide `team:presence` push (not about conversations). */
const record = (socket) => {
  const events = []
  socket.onAny((event, payload) => event !== 'team:presence' && events.push({ event, payload }))
  return events
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 200))
const only = (events, name) => events.filter((e) => e.event === name).map((e) => e.payload)
const join = (socket, id) => socket.timeout(2000).emitWithAck('conversation:join', id)

describe('two API processes', () => {
  test('a reply saved on one process reaches allowed agents and the visitor on the other, personalised', async () => {
    const [replier, aOther, admin, b, visitor] = await Promise.all([
      agentOn(ctx.baseUrl, 'agentA'),
      agentOn(peerUrl, 'agentA'),
      agentOn(peerUrl, 'admin'),
      agentOn(peerUrl, 'agentB'),
      visitorOn(peerUrl, 'ofA'),
    ])
    const [aOtherEvents, adminEvents, bEvents, visitorEvents] = [aOther, admin, b, visitor].map(record)

    const reply = await replier.timeout(2000).emitWithAck('conversation:send-message', { conversationId: fx.ids.ofA, text: 'Hi there' })
    assert.equal(reply.ok, true)
    await settle()

    const [mine] = only(aOtherEvents, 'conversation:upsert')
    assert.equal(mine.conversation.id, fx.ids.ofA)
    assert.equal(mine.conversation.assignee, 'me')
    assert.equal(mine.message.author, 'You')
    const [adminView] = only(adminEvents, 'conversation:upsert')
    assert.equal(adminView.conversation.assignee, 'Agent A')
    assert.equal(adminView.message.author, 'Agent A')
    assert.deepEqual(bEvents, [])
    assert.deepEqual(only(visitorEvents, 'widget:message').map((message) => message.text), ['Hi there'])
  })

  test('a visitor message saved on one process reaches the agents and the visitor\'s other tab on the other', async () => {
    const [a, visitorTab] = await Promise.all([agentOn(peerUrl, 'agentA'), visitorOn(peerUrl, 'ofA')])
    const [aEvents, tabEvents] = [a, visitorTab].map(record)

    const res = await api()
      .post('/v1/widget/chat/messages')
      .set('X-Visitor-Token', ctx.helper.generateVisitorToken(fx.ids.ofA))
      .send({ text: 'from the widget' })
    assert.ok(res.status < 300, res.text)
    await settle()

    const [pushed] = only(aEvents, 'conversation:upsert')
    assert.equal(pushed.conversation.id, fx.ids.ofA)
    assert.equal(pushed.notify, true)
    assert.deepEqual(only(tabEvents, 'widget:message').map((message) => message.text), ['from the widget'])
  })

  test('presence and typing span both processes', async () => {
    const [a, admin, visitor] = await Promise.all([
      agentOn(ctx.baseUrl, 'agentA'),
      agentOn(peerUrl, 'admin'),
      visitorOn(ctx.baseUrl, 'ofA'),
    ])
    const [aEvents, visitorEvents] = [a, visitor].map(record)

    assert.deepEqual(await join(a, fx.ids.ofA), { ok: true })
    assert.deepEqual(await join(admin, fx.ids.ofA), { ok: true })
    await settle()
    const viewers = only(aEvents, 'conversation:presence').at(-1).viewers.map((viewer) => viewer.name).sort()
    assert.deepEqual(viewers, ['Admin', 'Agent A'])

    admin.emit('conversation:typing', { conversationId: fx.ids.ofA, typing: true })
    await settle()
    assert.deepEqual(only(visitorEvents, 'widget:typing').at(-1), { typing: true })
    const typing = only(aEvents, 'conversation:presence').at(-1).viewers.find((viewer) => viewer.name === 'Admin').typing
    assert.equal(typing, 'reply')
  })

  test('a hand-over on one process removes the conversation from the previous agent on the other', async () => {
    const [aPeer, bPeer] = await Promise.all([agentOn(peerUrl, 'agentA'), agentOn(peerUrl, 'agentB')])
    const [aEvents, bEvents] = [aPeer, bPeer].map(record)
    assert.deepEqual(await join(aPeer, fx.ids.ofA), { ok: true })

    const res = await api().post('/v1/conversations/assign').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, assigneeId: fx.users.agentB.id })
    assert.equal(res.status, 200)
    await settle()

    assert.deepEqual(only(aEvents, 'conversation:remove'), [{ id: fx.ids.ofA }])
    assert.equal(only(bEvents, 'conversation:upsert')[0].conversation.assignee, 'me')
    // The removed agent left the room on its own process, so later activity there does not reach it.
    aEvents.length = 0
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentB)).send({ conversationId: fx.ids.ofA, text: 'mine now' })
    await settle()
    assert.deepEqual(aEvents, [])
  })

  test('online agents and disconnectUser include the other process', async () => {
    const b = await agentOn(peerUrl, 'agentB')
    const { disconnectUser, onlineAgentIds } = await ctx.load('socket/index.js')
    assert.ok((await onlineAgentIds()).has(fx.users.agentB.id))

    const reason = new Promise((resolve) => b.once('disconnect', resolve))
    await disconnectUser(fx.users.agentB._id)
    assert.equal(await reason, 'io server disconnect')
  })
})

describe('worker process (Redis emitter)', () => {
  test('pushes from a process without a Socket.IO server reach agents and visitors on every process', async () => {
    const [a, admin, b, visitor] = await Promise.all([
      agentOn(ctx.baseUrl, 'agentA'),
      agentOn(peerUrl, 'admin'),
      agentOn(peerUrl, 'agentB'),
      visitorOn(peerUrl, 'ofA'),
    ])
    const [aEvents, adminEvents, bEvents, visitorEvents] = [a, admin, b, visitor].map(record)
    const conversation = await ctx.models.Conversation.findById(fx.ids.ofA)

    worker.emitToVisitor(fx.ids.ofA, 'widget:status', { status: 'resolved', canRate: true })
    await worker.emitConversationToAgents(conversation, conversation, {
      all: { conversation: { id: fx.ids.ofA, assignee: 'Agent A' }, notify: true },
      byUser: { [fx.users.agentA.id]: { conversation: { id: fx.ids.ofA, assignee: 'me' }, notify: true } },
    })
    await settle()

    assert.deepEqual(only(visitorEvents, 'widget:status'), [{ status: 'resolved', canRate: true }])
    assert.equal(only(aEvents, 'conversation:upsert')[0].conversation.assignee, 'me')
    assert.equal(only(adminEvents, 'conversation:upsert')[0].conversation.assignee, 'Agent A')
    assert.deepEqual(bEvents, [])
  })
})
