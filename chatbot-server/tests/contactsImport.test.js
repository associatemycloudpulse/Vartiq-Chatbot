// Tests for the bulk contact upload (POST /v1/contacts/import). Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx

before(async () => {
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await ctx.models.Contact.deleteMany({})
})

const upload = (body, token = fx.tokens.admin) =>
  request(ctx.baseUrl).post('/v1/contacts/import').set({ Authorization: `Bearer ${token}` }).send(body)

describe('POST /contacts/import', () => {
  test('creates new contacts, tags them and reports rejected rows with their spreadsheet row', async () => {
    const res = await upload({
      tag: 'Spring Sale',
      contacts: [
        { name: 'Asha Rao', email: 'ASHA@example.com', phone: 9876543210, labels: 'vip, paid' },
        { name: 'No Email', email: '' },
        { name: '', email: 'x@example.com' },
        { name: 'Bad', email: 'not-an-email' },
        { name: 'Asha Again', email: 'asha@example.com', phone: '9000000000' },
        { name: 'No Phone', email: 'nophone@example.com' },
      ],
    })
    assert.equal(res.status, 200)
    assert.deepEqual(
      { created: res.body.data.created, updated: res.body.data.updated, skipped: res.body.data.skipped },
      { created: 1, updated: 0, skipped: 5 },
    )
    assert.deepEqual(res.body.data.errors.map((e) => [e.row, e.reason]), [
      [3, 'missing_email'],
      [4, 'missing_name'],
      [5, 'invalid_email'],
      [6, 'duplicate_in_file'],
      [7, 'missing_phone'],
    ])
    const contact = await ctx.models.Contact.findOne({ email: 'asha@example.com' })
    assert.equal(contact.phone, '9876543210')
    assert.deepEqual([...contact.labels].sort(), ['Spring Sale', 'paid', 'vip'])
  })

  test('updates a known email without erasing filled columns or unsubscribing', async () => {
    const unsubscribedAt = new Date()
    await ctx.models.Contact.create({ name: 'Old', email: 'a@example.com', company: 'Acme', labels: ['old'], unsubscribedAt })
    const res = await upload({ tag: 'new', contacts: [{ name: 'New Name', email: 'a@example.com', phone: '9111111111', company: '', city: 'Pune' }] })
    assert.equal(res.body.data.updated, 1)
    assert.equal(res.body.data.created, 0)
    const contact = await ctx.models.Contact.findOne({ email: 'a@example.com' })
    assert.equal(contact.name, 'New Name')
    assert.equal(contact.company, 'Acme')
    assert.equal(contact.city, 'Pune')
    assert.deepEqual([...contact.labels].sort(), ['new', 'old'])
    assert.ok(contact.unsubscribedAt)
  })

  test('refuses an empty or oversized chunk and a user without contact access', async () => {
    assert.equal((await upload({ contacts: [] })).status, 400)
    const tooMany = Array.from({ length: ctx.constant.contactImport.maxRowsPerRequest + 1 }, (_, i) => ({ name: 'n', email: `n${i}@example.com`, phone: '9111111111' }))
    assert.equal((await upload({ contacts: tooMany })).status, 400)
    const agentToken = fx.tokens.agent
    if (agentToken) assert.ok([401, 403].includes((await upload({ contacts: [{ name: 'a', email: 'a@example.com' }] }, agentToken)).status))
  })
})

describe('POST /contacts/import/check', () => {
  const check = (body) => request(ctx.baseUrl).post('/v1/contacts/import/check').set({ Authorization: `Bearer ${fx.tokens.admin}` }).send(body)

  test('reports each row\'s problem and which emails already exist, and saves nothing', async () => {
    await ctx.models.Contact.create({ name: 'Old', email: 'old@example.com', phone: '9876543210' })
    const res = await check({
      contacts: [
        { _row: 2, name: 'New', email: 'New@Example.com', phone: '9111111111' },
        { _row: 3, name: 'Old Again', email: 'old@example.com', phone: '9222222222' },
        { _row: 4, name: 'Bad', email: 'nope', phone: '9333333333' },
        { _row: 5, name: 'No Phone', email: 'np@example.com' },
      ],
    })
    assert.equal(res.status, 200)
    assert.deepEqual(
      res.body.data.results.map((r) => [r.row, r.email, r.reason, r.existing]),
      [
        [2, 'new@example.com', null, false],
        [3, 'old@example.com', null, true],
        [4, 'nope', 'invalid_email', false],
        [5, 'np@example.com', 'missing_phone', false],
      ],
    )
    assert.equal(await ctx.models.Contact.countDocuments({}), 1)
  })

  test('refuses an empty chunk', async () => {
    assert.equal((await check({ contacts: [] })).status, 400)
  })
})

describe('POST /contacts/save phone and contact content', () => {
  const save = (body) => request(ctx.baseUrl).post('/v1/contacts/save').set({ Authorization: `Bearer ${fx.tokens.admin}` }).send(body)

  test('accepts a real international number and stores the optional contact content', async () => {
    const res = await save({ name: 'Asha', email: 'asha@example.com', phone: '+919876543210', contactContent: 'Prefers calls' })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.contactContent, 'Prefers calls')
  })

  test('refuses an invalid number, and leaves content optional', async () => {
    assert.equal((await save({ name: 'Bad', email: 'bad@example.com', phone: '+91123' })).status, 400)
    assert.equal((await save({ name: 'None', email: 'none@example.com' })).status, 201)
  })

  test('lets a contact keep a phone saved before the check', async () => {
    const old = await ctx.models.Contact.create({ name: 'Old', email: 'old@example.com', phone: '98765 43210' })
    const res = await save({ id: String(old._id), name: 'Old Renamed', email: 'old@example.com', phone: '98765 43210' })
    assert.equal(res.status, 200)
  })
})
