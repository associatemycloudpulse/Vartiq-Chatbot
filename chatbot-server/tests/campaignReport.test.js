// Tests for campaign reports: the numbers per campaign and ad set, the open pixel and tracked links in the emails, the public
// tracking endpoints (signed tokens, no open redirect) and unsubscribe attribution. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let helper
let service
let Contact
let Campaign
let AdSet
let CampaignDelivery

before(async () => {
  ctx = await startTestServer()
  helper = (await ctx.load('helpers/helper.js')).default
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
  await Promise.all([Campaign.deleteMany({}), AdSet.deleteMany({}), Contact.deleteMany({}), CampaignDelivery.deleteMany({})])
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })

/** A campaign with one ad set and `rows` deliveries (each row is the fields of a CampaignDelivery besides adSet / contact / email). */
const seed = async (rows) => {
  const campaign = await Campaign.create({ name: 'Spring', objective: 'promotion' })
  const adSet = await AdSet.create({ campaign: campaign._id, name: 'VIPs', subject: 's', body: 'b', status: 'completed', startedAt: new Date() })
  const deliveries = []
  for (const [index, row] of rows.entries()) {
    const contact = await Contact.create({ name: `P${index}`, email: `p${index}@x.io` })
    deliveries.push(await CampaignDelivery.create({ adSet: adSet._id, contact: contact._id, email: contact.email, status: 'sent', ...row }))
  }
  return { campaign, adSet, deliveries }
}
const tokenOf = (url) => url.split('/').pop().replace(/\.gif$/, '')

describe('GET /campaigns/report and POST /campaigns/report/detail', () => {
  test('counts sent, failed, opened, clicked and unsubscribed people and gives the rates', async () => {
    const now = new Date()
    const { campaign } = await seed([
      { openedAt: now, openCount: 3, clickedAt: now, clickCount: 2 },
      { openedAt: now, openCount: 1 },
      { unsubscribedAt: now },
      { status: 'failed', error: 'mailbox full' },
      { status: 'failed', error: 'mailbox full' },
    ])
    const overview = (await api().get('/v1/campaigns/report').set(as(fx.tokens.admin))).body.data
    assert.equal(overview.campaigns.length, 1)
    const row = overview.campaigns[0]
    assert.deepEqual(
      [row.recipients, row.sent, row.failed, row.opened, row.opens, row.clicked, row.clicks, row.unsubscribed],
      [5, 3, 2, 2, 4, 1, 2, 1],
    )
    assert.equal(row.deliveryRate, 60)
    assert.equal(row.openRate, 66.7)
    assert.equal(row.clickRate, 33.3)
    assert.equal(overview.totals.sent, 3)

    const detail = (await api().post('/v1/campaigns/report/detail').set(as(fx.tokens.admin)).send({ id: campaign.id })).body.data
    assert.equal(detail.adSets.length, 1)
    assert.equal(detail.adSets[0].opened, 2)
    assert.deepEqual(detail.failureReasons, [{ reason: 'mailbox full', count: 2 }])
  })

  test('a campaign nobody has been emailed for yet reports zeros and no rates', async () => {
    await Campaign.create({ name: 'Empty', objective: 'awareness' })
    const [row] = (await api().get('/v1/campaigns/report').set(as(fx.tokens.admin))).body.data.campaigns
    assert.equal(row.sent, 0)
    assert.equal(row.openRate, null)
  })

  test('is for admins only, and an unknown campaign is a 404', async () => {
    assert.equal((await api().get('/v1/campaigns/report').set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().get('/v1/campaigns/report')).status, 401)
    const missing = await api().post('/v1/campaigns/report/detail').set(as(fx.tokens.admin)).send({ id: '64b64b64b64b64b64b64b64b' })
    assert.equal(missing.status, 404)
  })
})

describe('tracking links', () => {
  test('the open picture counts opens, keeps the first time and always answers with a GIF', async () => {
    const { deliveries } = await seed([{}])
    const token = tokenOf(helper.trackOpenUrl(deliveries[0]._id))
    for (let i = 0; i < 2; i += 1) {
      const res = await api().get(`/v1/track/open/${token}.gif`)
      assert.equal(res.status, 200)
      assert.equal(res.headers['content-type'], 'image/gif')
    }
    const row = await CampaignDelivery.findById(deliveries[0]._id)
    assert.equal(row.openCount, 2)
    assert.ok(row.openedAt)
    const bad = await api().get('/v1/track/open/not-a-token.gif')
    assert.equal(bad.status, 200)
    assert.equal(await CampaignDelivery.countDocuments({ openCount: { $gt: 0 } }), 1)
  })

  test('a click is counted and redirects to the address inside the token, and only to that', async () => {
    const { deliveries } = await seed([{}])
    const token = tokenOf(helper.trackClickUrl(deliveries[0]._id, 'https://example.com/sale?a=1&b=2'))
    const res = await api().get(`/v1/track/click/${token}`).redirects(0)
    assert.equal(res.status, 302)
    assert.equal(res.headers.location, 'https://example.com/sale?a=1&b=2')
    const row = await CampaignDelivery.findById(deliveries[0]._id)
    assert.equal(row.clickCount, 1)
    assert.ok(row.openedAt, 'a click also counts as an open')

    assert.equal((await api().get(`/v1/track/click/${token}x`).redirects(0)).status, 404)
    const jsLink = tokenOf(helper.trackClickUrl(deliveries[0]._id, 'javascript:alert(1)'))
    assert.equal((await api().get(`/v1/track/click/${jsLink}`).redirects(0)).status, 404)
  })

  test('an email carries the pixel and turns web addresses in the body into tracked links', async () => {
    await Contact.create({ name: 'Asha Rao', email: 'asha@x.io' })
    const campaign = await Campaign.create({ name: 'Spring', objective: 'promotion' })
    const adSet = await AdSet.create({
      campaign: campaign._id,
      name: 'All',
      subject: 'Hi',
      body: 'See https://example.com/sale?a=1&b=2. Thanks',
      status: 'running',
    })
    const sent = []
    await service.deliverAdSet(adSet.id, async (mail) => sent.push(mail))
    assert.equal(sent.length, 1)
    assert.match(sent[0].content, /<img src="[^"]+\/v1\/track\/open\/[^"]+\.gif"/)
    const link = sent[0].content.match(/href="([^"]*\/v1\/track\/click\/[^"]+)"/)
    assert.ok(link, 'the address became a tracked link')
    const location = (await api().get(new URL(link[1]).pathname).redirects(0)).headers.location
    assert.equal(location, 'https://example.com/sale?a=1&b=2')
  })
})

describe('unsubscribe attribution', () => {
  test('the contact who unsubscribes is credited to the campaign email they got last', async () => {
    const { deliveries } = await seed([{ sentAt: new Date() }])
    const url = helper.unsubscribeUrl(deliveries[0].contact)
    const res = await api().post(new URL(url).pathname + new URL(url).search)
    assert.equal(res.status, 200)
    assert.ok((await CampaignDelivery.findById(deliveries[0]._id)).unsubscribedAt)
    const [row] = (await api().get('/v1/campaigns/report').set(as(fx.tokens.admin))).body.data.campaigns
    assert.equal(row.unsubscribed, 1)
  })
})
