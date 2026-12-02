// REST + service tests for campaigns and ad sets: admin-only access, validation, audience counting, launch rules,
// scheduling, cancelling and the delivery loop (with a fake email sender). Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let service
let Contact
let Campaign
let AdSet
let CampaignDelivery

before(async () => {
  ctx = await startTestServer()
  service = await ctx.load('services/campaignService.js')
  Contact = (await ctx.load('models/contact.model.js')).default
  Campaign = (await ctx.load('models/campaign.model.js')).default
  AdSet = (await ctx.load('models/adSet.model.js')).default
  CampaignDelivery = (await ctx.load('models/campaignDelivery.model.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  // The fixtures create contacts too; campaign audiences are counted from a clean slate.
  await Promise.all([Campaign.deleteMany({}), AdSet.deleteMany({}), Contact.deleteMany({}), CampaignDelivery.deleteMany({})])
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const post = (path, token, body) => api().post(path).set(as(token)).send(body)
const adSetBody = (campaignId, extra = {}) => ({
  campaignId,
  name: 'VIPs',
  audience: { labels: [], company: '' },
  subject: 'Hello {{contact_first_name}}',
  body: 'Hi {{contact_name}},\n\nSale starts today <b>now</b>.',
  ...extra,
})
const makeCampaign = async () =>
  (await post('/v1/campaigns/save', fx.tokens.admin, { name: 'Spring', objective: 'promotion' })).body.data
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const waitFor = async (check) => {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return
    await sleep(50)
  }
  assert.fail('timed out')
}

describe('campaign access and validation', () => {
  test('only admins reach the campaign API', async () => {
    assert.equal((await api().get('/v1/campaigns/list').set(as(fx.tokens.admin))).status, 200)
    assert.equal((await api().get('/v1/campaigns/list').set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().get('/v1/campaigns/list').set(as(fx.tokens.publicUser))).status, 403)
    assert.equal((await api().get('/v1/campaigns/list')).status, 401)
  })

  test('creates, updates, lists and deletes a campaign with its ad sets', async () => {
    const created = await post('/v1/campaigns/save', fx.tokens.admin, { name: ' Spring ', objective: 'promotion' })
    assert.equal(created.status, 201, created.body.message)
    assert.equal(created.body.data.name, 'Spring')
    const id = created.body.data.id

    const updated = await post('/v1/campaigns/save', fx.tokens.admin, { id, name: 'Spring 2', objective: 'awareness' })
    assert.equal(updated.status, 200)
    assert.equal((await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(id))).status, 201)

    const list = await api().get('/v1/campaigns/list').set(as(fx.tokens.admin))
    assert.equal(list.body.data[0].adSetCount, 1)
    const detail = await post('/v1/campaigns/detail', fx.tokens.admin, { id })
    assert.equal(detail.body.data.adSets.length, 1)

    assert.equal((await post('/v1/campaigns/delete', fx.tokens.admin, { id })).status, 200)
    assert.equal(await AdSet.countDocuments(), 0)
    assert.equal((await post('/v1/campaigns/detail', fx.tokens.admin, { id })).status, 404)
  })

  test('bad input is rejected', async () => {
    for (const body of [{ name: '', objective: 'promotion' }, { name: 'x', objective: 'nope' }, { name: 'x' }, { name: { $ne: 1 }, objective: 'promotion' }]) {
      assert.equal((await post('/v1/campaigns/save', fx.tokens.admin, body)).status, 400, JSON.stringify(body))
    }
    const campaign = await makeCampaign()
    for (const extra of [{ subject: '' }, { body: '' }, { name: '' }, { audience: { labels: 'vip' } }, { campaignId: 'bad' }]) {
      assert.equal((await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id, extra))).status, 400, JSON.stringify(extra))
    }
    assert.equal((await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody('0'.repeat(24)))).status, 404)
  })
})

describe('audience', () => {
  test('counts only contacts with an email, narrowed by tag and company', async () => {
    await Contact.create([
      { name: 'A One', email: 'a@x.io', labels: ['vip'], company: 'Acme' },
      { name: 'B Two', email: 'b@x.io', labels: ['lead'], company: 'Beta (Ltd)' },
      { name: 'C Three', messengerId: 'psid-1', labels: ['vip'] },
    ])
    const count = async (audience) => (await post('/v1/ad-sets/audience', fx.tokens.admin, { audience })).body.data.count
    assert.equal(await count({}), 2)
    assert.equal(await count({ labels: ['VIP'] }), 1)
    assert.equal(await count({ labels: ['vip', 'lead'] }), 2)
    assert.equal(await count({ company: 'acme' }), 1)
    assert.equal(await count({ company: 'Beta (Ltd)' }), 1)
    assert.equal(await count({ company: '.*' }), 0)
    // A comma-joined tag is split, and tags match whatever capitals the contact's tag was typed with.
    await Contact.updateOne({ email: 'a@x.io' }, { labels: ['VIP', 'Returning-Customer'] })
    assert.equal(await count({ labels: ['vip, returning-customer'] }), 1)
  })
})

describe('launching', () => {
  test('refuses an empty audience and a missing email setup', async () => {
    const campaign = await makeCampaign()
    const adSet = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id))).body.data
    assert.equal((await post('/v1/ad-sets/launch', fx.tokens.admin, { id: adSet.id })).status, 400)
    await assert.rejects(() => service.campaignService.launch({ id: adSet.id }, async () => {}), /no_audience/)
  })

  test('sends to every contact, personalised and escaped, then completes', async () => {
    await Contact.create([
      { name: 'Ann Lee', email: 'ann@x.io' },
      { name: 'Bob Ray', email: 'bob@x.io' },
      { name: 'Cy Fail', email: 'fail@x.io' },
    ])
    const campaign = await makeCampaign()
    const adSet = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id))).body.data
    const sent = []
    const send = async (mail) => {
      if (mail.to === 'fail@x.io') throw new Error('smtp down')
      sent.push(mail)
    }
    const result = await service.campaignService.launch({ id: adSet.id }, send)
    assert.equal(result.scheduled, false)
    await waitFor(async () => (await AdSet.findById(adSet.id)).status === 'completed')

    const saved = await AdSet.findById(adSet.id)
    assert.deepEqual({ total: saved.stats.total, sent: saved.stats.sent, failed: saved.stats.failed }, { total: 3, sent: 2, failed: 1 })
    const ann = sent.find((mail) => mail.to === 'ann@x.io')
    assert.equal(ann.subject, 'Hello Ann')
    assert.match(ann.content, /Hi Ann Lee,<\/p><p>Sale starts today &lt;b&gt;now&lt;\/b&gt;/)
    // A sent ad set can no longer be edited or launched again.
    assert.equal((await post('/v1/ad-sets/save', fx.tokens.admin, { ...adSetBody(campaign.id), id: adSet.id })).status, 409)
    await assert.rejects(() => service.campaignService.launch({ id: adSet.id }, send), /not_launchable/)
  })

  test('two launches arriving together send the ad set once', async () => {
    await Contact.create({ name: 'Ann Lee', email: 'ann@x.io' })
    const campaign = await makeCampaign()
    const adSet = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id))).body.data
    const sent = []
    const send = async (mail) => sent.push(mail)
    // Called on the service directly, as two server processes would (the in-memory duplicate guard sees neither).
    const results = await Promise.allSettled([1, 2, 3].map(() => service.campaignService.launch({ id: adSet.id }, send)))
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.ok(results.filter((result) => result.status === 'rejected').every((result) => /not_launchable/.test(result.reason.message)))
    await waitFor(async () => (await AdSet.findById(adSet.id)).status === 'completed')
    assert.equal(sent.length, 1)
  })

  test('scheduling needs a future time, can be cancelled, and the scheduler sends it when due', async () => {
    await Contact.create({ name: 'Ann Lee', email: 'ann@x.io' })
    const campaign = await makeCampaign()
    const past = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id, { scheduledAt: Date.now() - 1000 }))).body.data
    await assert.rejects(() => service.campaignService.launch({ id: past.id }, async () => {}), /schedule_in_past/)

    const future = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id, { scheduledAt: Date.now() + 60_000 }))).body.data
    const scheduled = await service.campaignService.launch({ id: future.id }, async () => {})
    assert.equal(scheduled.scheduled, true)
    assert.equal(scheduled.adSet.status, 'scheduled')
    assert.equal((await post('/v1/ad-sets/cancel', fx.tokens.admin, { id: future.id })).body.data.status, 'draft')
    assert.equal((await post('/v1/ad-sets/cancel', fx.tokens.admin, { id: future.id })).status, 409)

    await service.campaignService.launch({ id: future.id }, async () => {})
    await AdSet.updateOne({ _id: future.id }, { scheduledAt: new Date(Date.now() - 1000) })
    const sent = []
    assert.equal(await service.runDueAdSets(async (mail) => sent.push(mail)), 1)
    assert.equal(await service.runDueAdSets(async (mail) => sent.push(mail)), 0)
    await waitFor(async () => (await AdSet.findById(future.id)).status === 'completed')
    assert.equal(sent.length, 1)
  })
})

describe('unsubscribe', () => {
  const setup = async () => {
    await Contact.create([
      { name: 'Ann Lee', email: 'ann@x.io' },
      { name: 'Bob Ray', email: 'bob@x.io' },
    ])
    const campaign = await makeCampaign()
    const adSet = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id))).body.data
    return { campaign, adSet }
  }
  const tokenOf = (mail) => new URL(/href="([^"]+)"/.exec(mail.footer)[1]).searchParams.get('token')

  test('every campaign email carries an unsubscribe link and the one-click mail headers, one per contact', async () => {
    const { adSet } = await setup()
    const sent = []
    await service.campaignService.launch({ id: adSet.id }, async (mail) => sent.push(mail))
    await waitFor(async () => (await AdSet.findById(adSet.id)).status === 'completed')

    assert.equal(sent.length, 2)
    for (const mail of sent) {
      assert.match(mail.footer, /Unsubscribe<\/a>/)
      const url = /href="([^"]+)"/.exec(mail.footer)[1]
      assert.match(url, /\/v1\/contacts\/unsubscribe\?token=/)
      assert.equal(mail.headers['List-Unsubscribe'], `<${url}>`)
      assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click')
    }
    assert.notEqual(tokenOf(sent[0]), tokenOf(sent[1]), 'each contact has their own link')
  })

  test('the link shows a confirm page; the button unsubscribes; later campaigns skip that contact', async () => {
    const { campaign, adSet } = await setup()
    const sent = []
    await service.campaignService.launch({ id: adSet.id }, async (mail) => sent.push(mail))
    await waitFor(async () => (await AdSet.findById(adSet.id)).status === 'completed')
    const ann = sent.find((mail) => mail.to === 'ann@x.io')
    const token = tokenOf(ann)

    const page = await api().get('/v1/contacts/unsubscribe').query({ token })
    assert.equal(page.status, 200)
    assert.match(page.headers['content-type'], /html/)
    assert.match(page.text, /<form method="post" action="\/v1\/contacts\/unsubscribe">/)
    assert.equal((await Contact.findOne({ email: 'ann@x.io' })).unsubscribedAt, null, 'opening the link alone changes nothing')

    const done = await api().post('/v1/contacts/unsubscribe').query({ token })
    assert.equal(done.status, 200)
    assert.match(done.text, /You are unsubscribed/)
    assert.ok((await Contact.findOne({ email: 'ann@x.io' })).unsubscribedAt)
    assert.equal((await api().post('/v1/contacts/unsubscribe').query({ token })).status, 200, 'repeating it is fine')

    const second = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id, { name: 'Again' }))).body.data
    const again = []
    await service.campaignService.launch({ id: second.id }, async (mail) => again.push(mail))
    await waitFor(async () => (await AdSet.findById(second.id)).status === 'completed')
    assert.deepEqual(again.map((mail) => mail.to), ['bob@x.io'])
    assert.equal((await AdSet.findById(second.id)).stats.total, 1)
  })

  test('the audience count in the editor leaves unsubscribed contacts out', async () => {
    await setup()
    const count = async () => (await post('/v1/ad-sets/audience', fx.tokens.admin, { audience: { labels: [], company: '' } })).body.data.count
    assert.equal(await count(), 2)
    await Contact.updateOne({ email: 'bob@x.io' }, { unsubscribedAt: new Date() })
    assert.equal(await count(), 1)
  })

  test('bad, missing, expired-type and foreign tokens are refused with a page, nothing changes', async () => {
    await setup()
    const jwt = (await import('jsonwebtoken')).default
    const login = jwt.sign({ id: fx.users.admin.id }, process.env.JWT_SECRET)
    for (const token of [undefined, 'garbage', login]) {
      const res = await api().post('/v1/contacts/unsubscribe').query(token ? { token } : {})
      assert.equal(res.status, 400, String(token))
      assert.match(res.text, /not valid/)
      assert.equal((await api().get('/v1/contacts/unsubscribe').query(token ? { token } : {})).status, 400)
    }
    const gone = jwt.sign({ kind: 'unsubscribe', contactId: '64b7f0f0f0f0f0f0f0f0f0f0' }, process.env.JWT_SECRET)
    assert.equal((await api().post('/v1/contacts/unsubscribe').query({ token: gone })).status, 404)
    assert.equal(await Contact.countDocuments({ unsubscribedAt: { $ne: null } }), 0)
  })
})

describe('repeat-safe sending (delivery rows)', () => {
  /** A running ad set for three contacts, as a crashed earlier run would leave it: Ann sent, Bob mid-send, Cy not yet. */
  const interruptedAdSet = async () => {
    const [ann, bob, cy] = await Contact.create([
      { name: 'Ann Lee', email: 'ann@x.io' },
      { name: 'Bob Ray', email: 'bob@x.io' },
      { name: 'Cy Doe', email: 'cy@x.io' },
    ])
    const campaign = await makeCampaign()
    const draft = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id))).body.data
    const adSet = await AdSet.findByIdAndUpdate(draft.id, { status: 'running', startedAt: new Date(), recipientsListedAt: new Date() }, { returnDocument: 'after' })
    await CampaignDelivery.create([
      { adSet: adSet._id, contact: ann._id, name: ann.name, email: ann.email, status: 'sent', sentAt: new Date() },
      { adSet: adSet._id, contact: bob._id, name: bob.name, email: bob.email, status: 'sending' },
      { adSet: adSet._id, contact: cy._id, name: cy.name, email: cy.email },
    ])
    return adSet
  }

  test('a resumed send only emails the contacts not reached yet; one cut off mid-email is not emailed again', async () => {
    const adSet = await interruptedAdSet()
    const sent = []
    await service.deliverAdSet(adSet.id, async (mail) => sent.push(mail.to))

    assert.deepEqual(sent, ['cy@x.io'])
    const saved = await AdSet.findById(adSet.id)
    assert.equal(saved.status, 'completed')
    assert.deepEqual({ total: saved.stats.total, sent: saved.stats.sent, failed: saved.stats.failed }, { total: 3, sent: 2, failed: 1 })
    assert.match((await CampaignDelivery.findOne({ email: 'bob@x.io' })).error, /interrupted/)
  })

  test('two runs of the same send at once email every contact exactly once', async () => {
    await Contact.create(Array.from({ length: 6 }, (_, i) => ({ name: `Person ${i}`, email: `p${i}@x.io` })))
    const campaign = await makeCampaign()
    const draft = (await post('/v1/ad-sets/save', fx.tokens.admin, adSetBody(campaign.id))).body.data
    await AdSet.updateOne({ _id: draft.id }, { status: 'running', startedAt: new Date() })
    const sent = []
    const send = async (mail) => sent.push(mail.to)
    await Promise.all([service.deliverAdSet(draft.id, send), service.deliverAdSet(draft.id, send)])

    assert.equal(sent.length, 6)
    assert.equal(new Set(sent).size, 6)
    assert.equal(await CampaignDelivery.countDocuments({ adSet: draft.id }), 6)
    const saved = await AdSet.findById(draft.id)
    assert.equal(saved.status, 'completed')
    assert.equal(saved.stats.sent, 6)
  })

  test('a send job that gives up closes the ad set, counting the unreached contacts as failed', async () => {
    const adSet = await interruptedAdSet()
    await service.failAdSet(adSet.id)
    const saved = await AdSet.findById(adSet.id)
    assert.equal(saved.status, 'completed')
    assert.deepEqual({ total: saved.stats.total, sent: saved.stats.sent, failed: saved.stats.failed }, { total: 3, sent: 1, failed: 2 })
  })

  test('progress reports the numbers of a launched ad set, and deleting it removes its delivery rows', async () => {
    const adSet = await interruptedAdSet()
    await AdSet.updateOne({ _id: adSet._id }, { 'stats.total': 3, 'stats.sent': 1, 'stats.failed': 0 })
    const res = await post('/v1/ad-sets/progress', fx.tokens.admin, { id: adSet.id })
    assert.equal(res.status, 200)
    assert.deepEqual(
      { status: res.body.data.status, total: res.body.data.total, sent: res.body.data.sent, pending: res.body.data.pending },
      { status: 'running', total: 3, sent: 1, pending: 2 },
    )
    assert.equal((await post('/v1/ad-sets/progress', fx.tokens.agentA, { id: adSet.id })).status, 403)

    await AdSet.updateOne({ _id: adSet._id }, { status: 'completed' })
    assert.equal((await post('/v1/ad-sets/delete', fx.tokens.admin, { id: adSet.id })).status, 200)
    assert.equal(await CampaignDelivery.countDocuments({ adSet: adSet._id }), 0)
  })
})
