// Tests for the Socket.IO heartbeat: a dashboard connection that stops answering pings (a frozen browser, a dead network)
// is closed by the server, and its agent then shows as offline to the team. The ping timing is shortened through the
// environment, as SOCKET_PING_INTERVAL_MS / SOCKET_PING_TIMEOUT_MS would in production. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { io as connect } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

// Read when config/env.js loads, which happens inside startTestServer.
process.env.SOCKET_PING_INTERVAL_MS = '200'
process.env.SOCKET_PING_TIMEOUT_MS = '200'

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

const goOnline = (key) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth: { token: fx.tokens[key] }, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })

/** Resolves with the first `team:presence` entry of `key` that satisfies `match`, or rejects after `ms`. */
const snapshotWhere = (socket, key, match, ms = 4000) =>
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

/**
 * Makes a client go silent: it still looks connected to itself, but never answers a ping (engine.io-client answers each
 * server ping with a "pong" sent through _sendPacket, so that is what is switched off).
 */
const goSilent = (socket) => {
  socket.io.engine._sendPacket = () => {}
}

describe('heartbeat', () => {
  test('the server pings on the configured interval', async () => {
    const { env } = await ctx.load('config/env.js')
    assert.equal(env.socket.pingIntervalMs, 200)
    assert.equal(env.socket.pingTimeoutMs, 200)
  })

  test('an agent whose connection goes silent is closed by the server and shows offline', async () => {
    const admin = await goOnline('admin')
    const agent = await goOnline('agentB')
    await snapshotWhere(admin, 'agentB', (entry) => entry.presence !== 'offline')

    const gone = snapshotWhere(admin, 'agentB', (entry) => entry.presence === 'offline')
    const closed = new Promise((resolve) => agent.once('disconnect', resolve))
    goSilent(agent)
    assert.equal(await closed, 'transport close', 'the server dropped the silent connection')
    await gone
  })

  test('a connection that keeps answering stays online', async () => {
    const admin = await goOnline('admin')
    const agent = await goOnline('agentB')
    await snapshotWhere(admin, 'agentB', (entry) => entry.presence !== 'offline')
    // Several ping rounds pass; a healthy client answers every one.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    assert.equal(agent.connected, true)
  })
})
