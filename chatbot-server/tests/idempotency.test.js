// Idempotency-Key tests: a repeated request with the same key replays the first response instead of creating a second
// record (also when the copies race each other), a key cannot be reused for another body, a 4xx frees the key, a socket
// send retried over REST is saved once, and a result that arrives after the request deadline is still recorded.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import express from 'express'
import i18n from 'i18n'
import request from 'supertest'
import { io as connect } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let IdempotencyKey

before(async () => {
  ctx = await startTestServer()
  ;({ default: IdempotencyKey } = await ctx.load('models/idempotencyKey.model.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await IdempotencyKey.deleteMany({})
})

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** POST /v1/contacts/save as the admin, with `key` as the Idempotency-Key (none when undefined). */
const saveContact = (body, key) => {
  const req = request(ctx.baseUrl).post('/v1/contacts/save').set({ Authorization: `Bearer ${fx.tokens.admin}` })
  if (key !== undefined) req.set('Idempotency-Key', key)
  return req.send(body)
}
const contactsNamed = (name) => ctx.models.Contact.countDocuments({ name })

describe('Idempotency-Key', () => {
  test('a repeat with the same key replays the first response and creates nothing new', async () => {
    const body = { name: 'Key Once', email: 'once@customer.io' }
    const first = await saveContact(body, 'key-once-0001')
    assert.equal(first.status, 201)
    await wait(1100) // past the in-memory duplicate guard's cooldown, so only the key can stop the repeat

    const repeat = await saveContact(body, 'key-once-0001')
    assert.equal(repeat.status, 201)
    assert.equal(repeat.headers['idempotent-replayed'], 'true')
    assert.deepEqual(repeat.body, first.body)
    assert.equal(await contactsNamed('Key Once'), 1)
  })

  test('copies racing each other create exactly one record', async () => {
    const body = { name: 'Key Race', email: 'race@customer.io' }
    const results = await Promise.all(Array.from({ length: 8 }, () => saveContact(body, 'key-race-0001')))
    const created = results.filter((res) => res.status === 201)
    assert.ok(created.length >= 1)
    assert.ok(results.every((res) => res.status === 201 || res.status === 409))
    assert.equal(new Set(created.map((res) => res.body.data.id)).size, 1)
    assert.equal(await contactsNamed('Key Race'), 1)
  })

  test('the same key with a different body is refused with 422', async () => {
    assert.equal((await saveContact({ name: 'Key A', email: 'key-a@customer.io' }, 'key-reuse-001')).status, 201)
    const reused = await saveContact({ name: 'Key B', email: 'key-b@customer.io' }, 'key-reuse-001')
    assert.equal(reused.status, 422)
    assert.equal(await contactsNamed('Key B'), 0)
  })

  test('a 4xx frees the key, so the corrected form can be sent with it', async () => {
    // ca@customer.io already belongs to a fixture contact: saving it again is refused with 409.
    assert.equal((await saveContact({ name: 'Key Fix', email: 'ca@customer.io' }, 'key-fix-00001')).status, 409)
    const fixed = await saveContact({ name: 'Key Fix', email: 'fixed@customer.io' }, 'key-fix-00001')
    assert.equal(fixed.status, 201)
    assert.equal(await contactsNamed('Key Fix'), 1)
  })

  /**
   * Makes freeing a key (the delete after a 4xx) take `ms`, like a loaded or remote database, for the duration of `work`. The
   * answer to the failed request must only be sent once the key is really free, so the instant retry in `work` can never
   * meet the old row. (Before the fix this was refused with 422 'key_reused' every time the delete took longer than the
   * client's round trip.)
   */
  const withSlowKeyDelete = async (ms, work) => {
    const realDeleteOne = IdempotencyKey.deleteOne.bind(IdempotencyKey)
    IdempotencyKey.deleteOne = (...args) => {
      const query = realDeleteOne(...args)
      return { then: (resolve, reject) => wait(ms).then(() => query).then(resolve, reject) }
    }
    try {
      await work()
    } finally {
      IdempotencyKey.deleteOne = realDeleteOne
    }
  }

  test('a corrected retry sent the moment a 4xx arrives is accepted even when the database is slow to free the key', async () => {
    await withSlowKeyDelete(80, async () => {
      for (let round = 0; round < 5; round += 1) {
        const key = `key-slow-rest-${round}`
        assert.equal((await saveContact({ name: `Slow ${round}`, email: 'ca@customer.io' }, key)).status, 409)
        // No pause: the retry goes out as soon as the 409 is received.
        const fixed = await saveContact({ name: `Slow ${round}`, email: `slow${round}@customer.io` }, key)
        assert.equal(fixed.status, 201, `round ${round}: ${fixed.body.message}`)
        assert.equal(fixed.headers['idempotent-replayed'], undefined)
        assert.equal(await contactsNamed(`Slow ${round}`), 1)
      }
    })
  })

  test('the same over the socket: a failed send frees its key before the error is acknowledged', async () => {
    const socket = await new Promise((resolve, reject) => {
      const client = connect(ctx.baseUrl, { auth: { token: fx.tokens.agentA }, transports: ['websocket'], reconnection: false, forceNew: true })
      client.once('connect', () => resolve(client))
      client.once('connect_error', reject)
    })
    try {
      await withSlowKeyDelete(80, async () => {
        const send = (conversationId) => socket.timeout(3000).emitWithAck('conversation:send-message', { conversationId, text: 'Corrected send', idempotencyKey: 'send-slow-0001' })
        // A conversation that does not exist is refused (404); the same key with the real conversation must then run.
        const refused = await send('0'.repeat(24))
        assert.equal(refused.ok, false)
        const sent = await send(fx.ids.ofA)
        assert.equal(sent.ok, true, JSON.stringify(sent))
        assert.equal(await ctx.models.Message.countDocuments({ text: 'Corrected send' }), 1)
      })
    } finally {
      socket.disconnect()
    }
  })

  test('the stored response is already there when the first answer is received, even when the database is slow', async () => {
    const realUpdateOne = IdempotencyKey.updateOne.bind(IdempotencyKey)
    IdempotencyKey.updateOne = (...args) => {
      const query = realUpdateOne(...args)
      return { then: (resolve, reject) => wait(80).then(() => query).then(resolve, reject) }
    }
    try {
      const body = { name: 'Slow Store', email: 'slowstore@customer.io' }
      const first = await saveContact(body, 'key-slow-store-1')
      assert.equal(first.status, 201)
      // The retry follows at once (the in-memory duplicate guard is not involved: it only holds identical requests in flight).
      const record = await IdempotencyKey.findOne({ key: 'key-slow-store-1' }).lean()
      assert.equal(record.status, 'done')
      assert.equal(record.statusCode, 201)
    } finally {
      IdempotencyKey.updateOne = realUpdateOne
    }
  })

  test('the same key from another user is a separate request', async () => {
    const body = { name: 'Key Shared', email: 'shared@customer.io' }
    assert.equal((await saveContact(body, 'key-shared-01')).status, 201)
    await IdempotencyKey.updateMany({}, { caller: 'user:someone-else' })
    await wait(1100)
    // Same body again from the admin: not a replay, so it reaches the service (which refuses the taken email).
    const again = await saveContact(body, 'key-shared-01')
    assert.equal(again.headers['idempotent-replayed'], undefined)
    assert.equal(again.status, 409)
  })

  test('a malformed key is refused and requests without a key work as before', async () => {
    assert.equal((await saveContact({ name: 'Key Bad', email: 'bad@customer.io' }, 'short')).status, 400)
    assert.equal((await saveContact({ name: 'Key Bad', email: 'bad@customer.io' }, 'has spaces in it')).status, 400)
    assert.equal((await saveContact({ name: 'No Key', email: 'nokey@customer.io' })).status, 201)
    assert.equal(await IdempotencyKey.countDocuments(), 0)
  })

  test('a reply sent over the socket and retried over REST with the same key is saved once', async () => {
    const socket = await new Promise((resolve, reject) => {
      const client = connect(ctx.baseUrl, { auth: { token: fx.tokens.agentA }, transports: ['websocket'], reconnection: false, forceNew: true })
      client.once('connect', () => resolve(client))
      client.once('connect_error', reject)
    })
    try {
      const body = { conversationId: fx.ids.ofA, text: 'Sent once, retried twice' }
      const viaSocket = await socket.timeout(2000).emitWithAck('conversation:send-message', { ...body, idempotencyKey: 'send-key-0001' })
      assert.equal(viaSocket.ok, true)
      await wait(1100)

      // The acknowledgement was "lost": the app retries the same draft over REST, then over the socket again.
      const viaRest = await request(ctx.baseUrl)
        .post('/v1/conversations/send-message')
        .set({ Authorization: `Bearer ${fx.tokens.agentA}`, 'Idempotency-Key': 'send-key-0001' })
        .send(body)
      assert.equal(viaRest.status, 201)
      assert.equal(viaRest.headers['idempotent-replayed'], 'true')
      assert.equal(viaRest.body.data.message.id, viaSocket.data.message.id)
      const again = await socket.timeout(2000).emitWithAck('conversation:send-message', { ...body, idempotencyKey: 'send-key-0001' })
      assert.equal(again.data.message.id, viaSocket.data.message.id)

      assert.equal(await ctx.models.Message.countDocuments({ text: body.text }), 1)
    } finally {
      socket.disconnect()
    }
  })

  test('a result that arrives after the deadline answered 503 is replayed to the retry', async () => {
    const [{ idempotent }, { default: requestTimeout }, { default: sendResponse }] = await Promise.all([
      ctx.load('middleware/idempotency.js'),
      ctx.load('middleware/requestTimeout.js'),
      ctx.load('utils/sendResponse.js'),
    ])
    let runs = 0
    const app = express()
    app.use(i18n.init)
    app.use(express.json())
    app.use((req, res, next) => {
      req.user = { _id: 'late-user' }
      next()
    })
    app.post('/slow', requestTimeout(50), idempotent('late-test'), async (req, res) => {
      runs += 1
      await wait(150)
      sendResponse(res, 201, { run: runs }, 'Created.')
    })

    const first = await request(app).post('/slow').set('Idempotency-Key', 'late-key-0001').send({ a: 1 })
    assert.equal(first.status, 503)
    // The handler finishes and its result is recorded; until then the retry is told to wait (503). Retry until it is recorded, so a slow
    // disk under the test database cannot make this depend on one fixed delay.
    await wait(250)
    let retry = await request(app).post('/slow').set('Idempotency-Key', 'late-key-0001').send({ a: 1 })
    for (let attempt = 0; attempt < 30 && retry.status === 503; attempt += 1) {
      await wait(100)
      retry = await request(app).post('/slow').set('Idempotency-Key', 'late-key-0001').send({ a: 1 })
    }
    assert.equal(retry.status, 201)
    assert.equal(retry.headers['idempotent-replayed'], 'true')
    assert.equal(retry.body.data.run, 1)
    assert.equal(runs, 1)
  })
})
