// Tests for two hardening steps: the saved Messenger secrets are encrypted in MongoDB (and still work as plain text in
// code), and a request carrying a MongoDB operator key ("$ne" ...) is refused before any route runs. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let Channel
let channelService

before(async () => {
  ctx = await startTestServer()
  ;({ default: Channel } = await ctx.load('models/channel.model.js'))
  channelService = await ctx.load('services/channelService.js')
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await Channel.deleteMany({})
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const rawChannel = () => mongoose.connection.collection('channels').findOne({ type: 'messenger' })

describe('Messenger secrets at rest', () => {
  test('are saved encrypted, and read back as plain text', async () => {
    await Channel.create({ type: 'messenger', verifyToken: 'v', pageId: 'P1', pageAccessToken: 'EAAG-secret-token', appSecret: 'the-app-secret' })

    const raw = await rawChannel()
    for (const field of ['pageAccessToken', 'appSecret']) {
      assert.match(raw[field], /^enc:v1:[\w+/=]+:[\w+/=]+:[\w+/=]+$/, field)
    }
    assert.ok(!JSON.stringify(raw).includes('EAAG-secret-token'))
    assert.ok(!JSON.stringify(raw).includes('the-app-secret'))

    const channel = await channelService.getMessengerChannel({ withSecrets: true })
    assert.equal(channel.pageAccessToken, 'EAAG-secret-token')
    assert.equal(channel.appSecret, 'the-app-secret')
  })

  test('the same secret is stored differently each time, and clearing it stores null', async () => {
    await Channel.create({ type: 'messenger', verifyToken: 'v', pageAccessToken: 'same', appSecret: 'same' })
    const first = await rawChannel()
    assert.notEqual(first.pageAccessToken, first.appSecret)

    const channel = await channelService.getMessengerChannel({ withSecrets: true })
    Object.assign(channel, { pageAccessToken: null, appSecret: null })
    await channel.save()
    const cleared = await rawChannel()
    assert.equal(cleared.pageAccessToken, null)
    assert.equal(cleared.appSecret, null)
  })

  test('a changed stored value is detected and refused', async () => {
    await Channel.create({ type: 'messenger', verifyToken: 'v', pageAccessToken: 'token-1', appSecret: 's' })
    const raw = await rawChannel()
    const [iv, tag, data] = raw.pageAccessToken.slice('enc:v1:'.length).split(':')
    const flipped = Buffer.from(data, 'base64')
    flipped[0] ^= 1
    await mongoose.connection.collection('channels').updateOne({ type: 'messenger' }, { $set: { pageAccessToken: `enc:v1:${iv}:${tag}:${flipped.toString('base64')}` } })
    const channel = await channelService.getMessengerChannel({ withSecrets: true })
    assert.throws(() => channel.pageAccessToken)
  })

  test('secrets saved as plain text before the key was set stay readable and are encrypted at startup', async () => {
    await mongoose.connection.collection('channels').insertOne({ type: 'messenger', verifyToken: 'v', pageId: 'P1', pageAccessToken: 'old-plain-token', appSecret: 'old-plain-secret' })
    assert.equal((await channelService.getMessengerChannel({ withSecrets: true })).pageAccessToken, 'old-plain-token')

    assert.equal(await channelService.encryptStoredSecrets(), 2)
    const raw = await rawChannel()
    assert.ok(raw.pageAccessToken.startsWith('enc:v1:'))
    assert.ok(raw.appSecret.startsWith('enc:v1:'))
    const channel = await channelService.getMessengerChannel({ withSecrets: true })
    assert.equal(channel.pageAccessToken, 'old-plain-token')
    assert.equal(channel.appSecret, 'old-plain-secret')
    assert.equal(await channelService.encryptStoredSecrets(), 0, 'nothing left to encrypt')
  })

  test('the secrets never appear in the Inboxes status the browser gets', async () => {
    await Channel.create({ type: 'messenger', verifyToken: 'v', pageId: 'P1', pageAccessToken: 'EAAG-secret-token', appSecret: 'the-app-secret' })
    const res = await api().get('/v1/channels').set(as(fx.tokens.admin))
    assert.equal(res.status, 200, res.body.message)
    assert.ok(!JSON.stringify(res.body).includes('EAAG-secret-token'))
    assert.ok(!JSON.stringify(res.body).includes('the-app-secret'))
    assert.ok(!JSON.stringify(res.body).includes('enc:v1:'))
  })
})

describe('operator keys in a request', () => {
  const login = (body) => api().post('/v1/auth/admin/login').send(body)

  test('a login with {"$ne": null} instead of text is refused', async () => {
    const res = await login({ email: { $ne: null }, password: { $ne: null } })
    assert.equal(res.status, 400)
    assert.equal(res.body.message, 'The request contains characters that are not allowed.')
  })

  test('operators hidden deeper in the body, inside arrays, or in a form body are refused', async () => {
    assert.equal((await login({ email: 'a@b.io', password: 'x', extra: { nested: [{ $where: '1' }] } })).status, 400)
    const form = await api().post('/v1/auth/admin/login').type('form').send('email[$gt]=&password[$gt]=')
    assert.equal(form.status, 400)
  })

  test('a "$" inside a value is allowed; only keys count', async () => {
    const res = await api()
      .post('/v1/conversations/send-message')
      .set(as(fx.tokens.agentA))
      .send({ conversationId: fx.ids.ofA, text: 'The price is $5 {"$ne": 1}' })
    assert.equal(res.status, 201, res.body.message)
  })

  test('applies before authentication, to query strings and to body-less requests alike', async () => {
    assert.equal((await api().post('/v1/auth/admin/login').send({ '$or': [] })).status, 400)
    assert.notEqual((await api().get('/v1/conversations/list').query({ 'status[$ne]': 'x' }).set(as(fx.tokens.admin))).status, 200)
    assert.equal((await api().get('/v1/conversations/list').set(as(fx.tokens.admin))).status, 200)
  })

  test('a Messenger delivery with an operator in its body is refused', async () => {
    const res = await api().post('/v1/webhooks/messenger').send({ object: 'page', entry: [{ id: 'P', messaging: [{ sender: { id: { $ne: 1 } } }] }] })
    assert.equal(res.status, 400)
  })
})
