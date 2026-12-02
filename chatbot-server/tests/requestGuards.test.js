// Request-guard tests: duplicate submissions of the same write (REST and socket) are refused while unrelated or
// different requests still run concurrently; a failed request can be retried at once; slow handlers get a 503; and
// the per-session write limiter counts only writes. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import express from 'express'
import i18n from 'i18n'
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
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Connects an agent socket and resolves once connected. */
const socketFor = (token) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })

const emitWithAck = (socket, event, arg) => new Promise((resolve) => socket.emit(event, arg, resolve))

/** Number of messages with `text` saved on a conversation. */
const savedCount = (id, text) => ctx.models.Message.countDocuments({ conversation: id, text })

/** Small app with the real i18n + error handler around one test route, for middleware-only tests. */
const miniApp = async (...handlers) => {
  const { errorHandler } = await ctx.load('middleware/errorHandler.js')
  const app = express()
  app.use(i18n.init)
  app.use(express.json())
  app.post('/t', ...handlers)
  app.use(errorHandler)
  return app
}

describe('duplicate submissions over REST', () => {
  test('the same reply sent twice at once is saved once; the copy gets 409', async () => {
    const send = () =>
      api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'Double click' })
    const statuses = (await Promise.all([send(), send()])).map((res) => res.status).sort()
    assert.deepEqual(statuses, [201, 409])
    assert.equal(await savedCount(fx.ids.ofA, 'Double click'), 1)
  })

  test('different replies, other agents and other conversations are not blocked', async () => {
    const results = await Promise.all([
      api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'One' }),
      api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'Two' }),
      api().post('/v1/conversations/send-message').set(as(fx.tokens.agentB)).send({ conversationId: fx.ids.ofB, text: 'One' }),
      api().get('/v1/conversations/list').set(as(fx.tokens.agentA)),
    ])
    assert.deepEqual(results.map((res) => res.status), [201, 201, 201, 200])
  })

  test('the same text can be sent again once the cooldown has passed', async () => {
    const send = () =>
      api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'Again' })
    assert.equal((await send()).status, 201)
    await wait(1100)
    assert.equal((await send()).status, 201)
    assert.equal(await savedCount(fx.ids.ofA, 'Again'), 2)
  })

  test('a refused request does not block a retry', async () => {
    // Agent A may not reply in Agent B's conversation (404); the key is freed right away, not after a cooldown.
    const body = { conversationId: fx.ids.ofB, text: 'Retry' }
    assert.equal((await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send(body)).status, 404)
    assert.equal((await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send(body)).status, 404)
  })
})

describe('duplicate submissions over the socket', () => {
  test('the same reply emitted twice at once is saved once', async () => {
    const a = await socketFor(fx.tokens.agentA)
    const payload = { conversationId: fx.ids.ofA, text: 'Socket double' }
    const acks = await Promise.all([emitWithAck(a, 'conversation:send-message', payload), emitWithAck(a, 'conversation:send-message', payload)])
    assert.deepEqual(acks.map((ack) => ack.ok).sort(), [false, true])
    assert.equal(acks.find((ack) => !ack.ok).error, 'conflict')
    assert.equal(await savedCount(fx.ids.ofA, 'Socket double'), 1)
  })

  test('mark-read is not deduplicated', async () => {
    const a = await socketFor(fx.tokens.agentA)
    const acks = await Promise.all([1, 2].map(() => emitWithAck(a, 'conversation:read', { conversationId: fx.ids.ofA })))
    assert.deepEqual(acks.map((ack) => ack.ok), [true, true])
  })
})

describe('request timeout', () => {
  test('a slow handler gets 503 and its late reply is dropped', async () => {
    const { default: requestTimeout } = await ctx.load('middleware/requestTimeout.js')
    const { default: sendResponse } = await ctx.load('utils/sendResponse.js')
    let lateReplyFailed = false
    const app = await miniApp(requestTimeout(100), async (req, res) => {
      await wait(250)
      try {
        sendResponse(res, 200, { late: true }, 'late')
      } catch {
        lateReplyFailed = true
      }
    })
    const res = await request(app).post('/t').send({})
    assert.equal(res.status, 503)
    assert.equal(res.body.success, false)
    await wait(250)
    assert.equal(lateReplyFailed, false)
  })

  test('a fast handler is untouched', async () => {
    const { default: requestTimeout } = await ctx.load('middleware/requestTimeout.js')
    const app = await miniApp(requestTimeout(500), (req, res) => res.status(201).json({ ok: true }))
    const res = await request(app).post('/t').send({})
    assert.equal(res.status, 201)
  })
})

describe('write limiter', () => {
  test('counts writes per session and ignores reads', async () => {
    const { writeLimiter } = await ctx.load('middleware/rateLimiter.js')
    const app = express()
    app.use(i18n.init)
    app.use(writeLimiter)
    app.all('/t', (req, res) => res.json({ ok: true }))
    const agent = request(app)
    for (let i = 0; i < 130; i += 1) assert.equal((await agent.get('/t').set(as('token-1'))).status, 200)
    for (let i = 0; i < 120; i += 1) assert.equal((await agent.post('/t').set(as('token-1'))).status, 200)
    assert.equal((await agent.post('/t').set(as('token-1'))).status, 429)
    // Another session is counted separately.
    assert.equal((await agent.post('/t').set(as('token-2'))).status, 200)
  })
})

describe('heavy limiter', () => {
  test('allows 10 heavy actions per minute per session, reads included, and says when to retry', async () => {
    const { heavyLimiter } = await ctx.load('middleware/rateLimiter.js')
    const app = express()
    app.use(i18n.init)
    app.get('/export', heavyLimiter, (req, res) => res.json({ ok: true }))
    app.post('/launch', heavyLimiter, (req, res) => res.json({ ok: true }))
    const agent = request(app)
    for (let i = 0; i < 5; i += 1) assert.equal((await agent.get('/export').set(as('heavy-1'))).status, 200)
    for (let i = 0; i < 5; i += 1) assert.equal((await agent.post('/launch').set(as('heavy-1'))).status, 200)
    const refused = await agent.post('/launch').set(as('heavy-1'))
    assert.equal(refused.status, 429)
    assert.equal(refused.body.success, false)
    assert.match(refused.body.message, /a few times a minute/)
    assert.ok(refused.body.data.retryAfter >= 1 && refused.body.data.retryAfter <= 60)
    assert.ok(refused.headers['retry-after'])
    assert.ok(refused.headers.ratelimit)
    // Another session has its own allowance.
    assert.equal((await agent.get('/export').set(as('heavy-2'))).status, 200)
  })

  test('is mounted on the CSV export', async () => {
    let last
    for (let i = 0; i < 11; i += 1) {
      last = await api().get('/v1/reports/export?from=2026-01-01&to=2026-01-31&tzOffset=0').set(as(fx.tokens.admin))
    }
    assert.equal(last.status, 429)
  })
})

describe('password-reset email limiter', () => {
  test('allows at most 5 reset requests per email address per hour', async () => {
    for (let i = 0; i < 5; i += 1) {
      assert.notEqual((await api().post('/v1/auth/forgot-password').send({ email: 'Flood@Test.io' })).status, 429)
    }
    // Same address in another case: still the same bucket (the limiter runs after validation lowercases it).
    const refused = await api().post('/v1/auth/forgot-password').send({ email: ' flood@test.io ' })
    assert.equal(refused.status, 429)
    assert.match(refused.body.message, /reset codes/)
    // Another address is not affected.
    assert.notEqual((await api().post('/v1/auth/forgot-password').send({ email: 'other@test.io' })).status, 429)
  })
})

describe('error responses', () => {
  /** Runs `work` with console.error replaced and returns what was logged. */
  const captureLog = async (work) => {
    const lines = []
    const original = console.error
    console.error = (...args) => lines.push(args.join(' '))
    try {
      await work()
    } finally {
      console.error = original
    }
    return lines.join('\n')
  }

  test('an unexpected failure answers with a generic message, an error id, and logs the details without secrets', async () => {
    const app = await miniApp(() => {
      throw new Error('Graph failed: https://graph.facebook.com/v20.0/me?access_token=EAAB-secret-123 password=hunter2')
    })
    let res
    const log = await captureLog(async () => {
      res = await request(app).post('/t?token=abc123').send({ password: 'hunter2' })
    })
    assert.equal(res.status, 500)
    assert.equal(res.body.success, false)
    assert.equal(res.body.data, null)
    assert.doesNotMatch(JSON.stringify(res.body), /graph|secret|hunter2/i)
    assert.match(res.headers['x-error-id'], /^[0-9a-f]{8}$/)
    assert.ok(log.includes(`[error ${res.headers['x-error-id']}] POST /t -> 500`), log)
    assert.doesNotMatch(log, /EAAB-secret-123|hunter2|abc123/)
    assert.match(log, /access_token=\[redacted\]/)
  })

  test('an error raised on purpose keeps its own message and is not logged as a crash', async () => {
    const helper = (await ctx.load('helpers/helper.js')).default
    const { StatusCodes } = await import('http-status-codes')
    const app = await miniApp(() => {
      throw helper.httpError(StatusCodes.CONFLICT, 'common.duplicate')
    })
    let res
    const log = await captureLog(async () => {
      res = await request(app).post('/t').send({})
    })
    assert.equal(res.status, 409)
    assert.equal(res.body.message, 'A record with these details already exists.')
    assert.equal(res.headers['x-error-id'], undefined)
    assert.equal(log, '')
  })

  test('a body over the size limit answers 413 with a readable message', async () => {
    const res = await api().post('/v1/marketing/demo-request').send({ message: 'x'.repeat(200 * 1024) })
    assert.equal(res.status, 413)
    assert.equal(res.body.success, false)
    assert.equal(res.body.message, 'That request is too large. Please shorten it and try again.')
  })

  test('redactSecrets blanks tokens, bearer headers and database passwords', async () => {
    const { redactSecrets } = await ctx.load('middleware/errorHandler.js')
    const text = redactSecrets('GET /x?access_token=abc&x=1 Authorization: Bearer eyJhbGci.abc.def mongodb+srv://admin:p4ss@cluster0.mongodb.net/db')
    assert.doesNotMatch(text, /abc&|eyJhbGci|p4ss/)
    assert.match(text, /x=1/)
    assert.match(text, /cluster0\.mongodb\.net/)
  })
})
