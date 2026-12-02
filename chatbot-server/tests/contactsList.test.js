// Tests for the paged, searchable contacts list (GET /v1/contacts/list). Run with `npm test`.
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

const list = (query, token = fx.tokens.admin) =>
  request(ctx.baseUrl).get('/v1/contacts/list').query(query).set({ Authorization: `Bearer ${token}` })

/** Creates `count` contacts "Person 01".."Person NN", the first one the most recently active. */
const seed = async (count) => {
  const now = Date.now()
  await ctx.models.Contact.insertMany(
    Array.from({ length: count }, (_, index) => ({
      name: `Person ${String(index + 1).padStart(2, '0')}`,
      email: `p${index + 1}@customer.io`,
      company: index % 2 ? 'Acme (EU)' : 'Globex',
      labels: index === 0 ? ['VIP'] : [],
      lastActivity: new Date(now - index * 1000),
    })),
  )
}

describe('GET /contacts/list', () => {
  test('returns a page at a time, most recently active first, with the total', async () => {
    await seed(5)
    const first = await list({ limit: 2 })
    assert.equal(first.status, 200, first.body.message)
    assert.deepEqual(first.body.data.contacts.map((contact) => contact.name), ['Person 01', 'Person 02'])
    assert.equal(first.body.data.hasMore, true)
    assert.equal(first.body.data.total, 5)

    const second = await list({ limit: 2, before: first.body.data.nextCursor })
    assert.deepEqual(second.body.data.contacts.map((contact) => contact.name), ['Person 03', 'Person 04'])
    assert.equal(second.body.data.total, undefined, 'the total comes with the first page only')

    const last = await list({ limit: 2, before: second.body.data.nextCursor })
    assert.deepEqual(last.body.data.contacts.map((contact) => contact.name), ['Person 05'])
    assert.equal(last.body.data.hasMore, false)
    assert.equal(last.body.data.nextCursor, null)
  })

  test('searches name, email, company, city and tags, taking the text literally', async () => {
    await seed(4)
    await ctx.models.Contact.updateOne({ email: 'p3@customer.io' }, { city: 'São Paulo' })
    const names = async (q) => (await list({ q })).body.data.contacts.map((contact) => contact.name)
    assert.deepEqual(await names('person 04'), ['Person 04'])
    assert.deepEqual(await names('P2@CUSTOMER'), ['Person 02'])
    assert.deepEqual(await names('globex'), ['Person 01', 'Person 03'])
    assert.deepEqual(await names('Acme (EU)'), ['Person 02', 'Person 04'], 'brackets are not a pattern')
    assert.deepEqual(await names('são'), ['Person 03'])
    assert.deepEqual(await names('vip'), ['Person 01'])
    assert.deepEqual(await names('.*'), [], 'a regex is not run')
    assert.equal((await list({ q: 'globex' })).body.data.total, 2)
  })

  test('limits and bad values are checked; only admins may read it', async () => {
    assert.equal((await list({ limit: 0 })).status, 400)
    assert.equal((await list({ limit: ctx.constant.contactPaging.maxPageSize + 1 })).status, 400)
    assert.equal((await list({ before: 'not-a-cursor' })).status, 400)
    assert.equal((await list({ before: Buffer.from(JSON.stringify([1, '$ne'])).toString('base64url') })).status, 400)
    assert.equal((await list({}, fx.tokens.agentA)).status, 403)
    assert.equal((await request(ctx.baseUrl).get('/v1/contacts/list')).status, 401)
    assert.equal((await list({})).body.data.contacts.length, 0, 'an empty workspace is an empty page')
  })

  test('contacts that unsubscribed are listed with the time they did', async () => {
    await seed(1)
    await ctx.models.Contact.updateOne({}, { unsubscribedAt: new Date() })
    const [contact] = (await list({})).body.data.contacts
    assert.equal(typeof contact.unsubscribedAt, 'number')
  })
})
