// Tests for the contact consent fields, the phone index and the consent rules (step 1 of the bulk import). Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { canMarket, mergeConsent, normalizePhone, parseConsent } from '../helpers/contactConsent.js'
import { startTestServer } from './helpers/testServer.js'

let ctx

before(async () => {
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  await ctx.reset()
  await ctx.models.Contact.deleteMany({})
})

describe('Contact model', () => {
  test('a new contact has unknown consent on every channel and no suppression', async () => {
    const contact = await ctx.models.Contact.create({ name: 'Asha', email: 'asha@example.com' })
    for (const channel of ['email', 'whatsapp', 'sms']) {
      assert.equal(contact.consent[channel].status, 'unknown')
      assert.equal(contact.consent[channel].at, null)
    }
    assert.equal(contact.unsubscribedAt, null)
    assert.equal(contact.suppressedAt.whatsapp, null)
    assert.equal(contact.suppressedAt.sms, null)
    assert.deepEqual([contact.jobTitle, contact.source, contact.list], ['', '', ''])
  })

  test('stores consent per channel with its source, time and evidence, independently', async () => {
    const at = new Date('2026-10-01T10:00:00Z')
    const created = await ctx.models.Contact.create({
      name: 'Ravi',
      phone: '+919876543210',
      list: 'prospects',
      jobTitle: 'CTO',
      source: 'webinar',
      consent: { whatsapp: { status: 'opted_in', source: 'signup form', at, evidence: 'form #42' } },
    })
    const contact = await ctx.models.Contact.findById(created.id).lean()
    assert.deepEqual(
      { status: contact.consent.whatsapp.status, source: contact.consent.whatsapp.source, evidence: contact.consent.whatsapp.evidence },
      { status: 'opted_in', source: 'signup form', evidence: 'form #42' },
    )
    assert.equal(contact.consent.whatsapp.at.getTime(), at.getTime())
    assert.equal(contact.consent.email.status, 'unknown')
    assert.equal(contact.consent.sms.status, 'unknown')
  })

  test('refuses an unknown consent status or list', async () => {
    await assert.rejects(ctx.models.Contact.create({ name: 'A', email: 'a@example.com', consent: { email: { status: 'maybe' } } }))
    await assert.rejects(ctx.models.Contact.create({ name: 'A', email: 'a@example.com', list: 'vips' }))
  })

  test('has a phone index, and still lets two contacts share a phone number or both have none', async () => {
    await ctx.models.Contact.syncIndexes()
    const indexes = await ctx.models.Contact.collection.indexes()
    const phoneIndex = indexes.find((index) => index.key.phone === 1)
    assert.ok(phoneIndex)
    assert.notEqual(phoneIndex.unique, true)
    await ctx.models.Contact.create({ name: 'A', email: 'a@example.com', phone: '+919876543210' })
    await ctx.models.Contact.create({ name: 'B', email: 'b@example.com', phone: '+919876543210' })
    await ctx.models.Contact.create({ name: 'C', email: 'c@example.com' })
    await ctx.models.Contact.create({ name: 'D', email: 'd@example.com' })
  })

  test('an existing contact saved before these fields is read with the defaults', async () => {
    const { insertedId } = await ctx.models.Contact.collection.insertOne({ name: 'Old', email: 'old@example.com', labels: [], phone: '' })
    const contact = await ctx.models.Contact.findById(insertedId)
    assert.equal(contact.consent.email.status, 'unknown')
    assert.equal(canMarket(contact, 'email'), false)
  })
})

describe('consent rules', () => {
  const optedIn = (channel) => ({ [channel]: { status: 'opted_in' } })

  test('uploaded contacts are never eligible without recorded consent', () => {
    assert.equal(canMarket({ email: 'a@example.com', phone: '+919876543210', consent: {} }, 'email'), false)
    assert.equal(canMarket({ email: 'a@example.com', phone: '+919876543210', consent: { email: { status: 'unknown' } } }, 'email'), false)
    assert.equal(canMarket({ phone: '+919876543210', consent: { whatsapp: { status: 'opted_out' } } }, 'whatsapp'), false)
  })

  test('email needs a valid address plus email consent; whatsapp and sms need a valid phone plus their own consent', () => {
    assert.equal(canMarket({ email: 'a@example.com', consent: optedIn('email') }, 'email'), true)
    assert.equal(canMarket({ consent: optedIn('email') }, 'email'), false)
    assert.equal(canMarket({ phone: '+919876543210', consent: optedIn('whatsapp') }, 'whatsapp'), true)
    assert.equal(canMarket({ phone: '+919876543210', consent: optedIn('whatsapp') }, 'sms'), false)
    assert.equal(canMarket({ phone: '12345', consent: optedIn('whatsapp') }, 'whatsapp'), false)
    assert.equal(canMarket({ email: 'a@example.com', phone: '+919876543210', consent: optedIn('email') }, 'whatsapp'), false)
  })

  test('an unsubscribed or suppressed channel stays excluded even with consent, and only that channel', () => {
    const contact = {
      email: 'a@example.com',
      phone: '+919876543210',
      unsubscribedAt: new Date(),
      suppressedAt: { whatsapp: null, sms: new Date() },
      consent: { email: { status: 'opted_in' }, whatsapp: { status: 'opted_in' }, sms: { status: 'opted_in' } },
    }
    assert.equal(canMarket(contact, 'email'), false)
    assert.equal(canMarket(contact, 'sms'), false)
    assert.equal(canMarket(contact, 'whatsapp'), true)
    assert.equal(canMarket(contact, 'fax'), false)
  })

  test('mergeConsent records an upload\'s opt-in / opt-out and ignores a blank cell', () => {
    const current = { status: 'opted_out', source: 'old', at: new Date(0), evidence: '' }
    assert.equal(mergeConsent(current, { status: 'unknown' }), current)
    assert.equal(mergeConsent(current, undefined), current)
    const next = mergeConsent(current, { status: 'opted_in', source: 'file.csv', evidence: 'row 4' })
    assert.deepEqual([next.status, next.source, next.evidence], ['opted_in', 'file.csv', 'row 4'])
    assert.ok(next.at instanceof Date)
  })

  test('parseConsent understands common yes / no cells and flags the rest', () => {
    assert.equal(parseConsent('Yes'), 'opted_in')
    assert.equal(parseConsent(' TRUE '), 'opted_in')
    assert.equal(parseConsent('Unsubscribed'), 'opted_out')
    assert.equal(parseConsent('0'), 'opted_out')
    assert.equal(parseConsent(''), 'unknown')
    assert.equal(parseConsent(undefined), 'unknown')
    assert.equal(parseConsent('perhaps'), null)
  })

  test('normalizePhone gives the international form, using a default country only for numbers without one', () => {
    assert.equal(normalizePhone('+91 98765 43210'), '+919876543210')
    assert.equal(normalizePhone('98765 43210', 'IN'), '+919876543210')
    assert.equal(normalizePhone('9876543210'), null)
    assert.equal(normalizePhone('12345', 'IN'), null)
    assert.equal(normalizePhone(''), null)
    assert.equal(normalizePhone(null), null)
  })
})
