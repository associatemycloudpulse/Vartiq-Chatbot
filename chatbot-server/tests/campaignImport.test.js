// REST tests for the bulk campaign upload (POST /v1/campaigns/import/check and /v1/campaigns/import): admin-only access, the 1 MB file
// limit, grouping rows by campaign_key into one campaign, draft ad sets with the default audience (no audience tags), stored schedules,
// nothing sent or launched, parts of a big group, limits, retries (Idempotency-Key) and the regular New Ad Set form still taking tags.
// The pure rules are in tests/campaignImportRows.test.js. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let Contact
let Campaign
let AdSet
let CampaignDelivery

before(async () => {
  ctx = await startTestServer()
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

const MB = 1024 * 1024
const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const post = (path, token, body, headers = {}) => api().post(path).set(as(token)).set(headers).send(body)
const check = (rows, extra = {}) => post('/v1/campaigns/import/check', fx.tokens.admin, { fileSize: 2048, rows, ...extra })
const importGroups = (campaigns, extra = {}, headers = {}) => post('/v1/campaigns/import', fx.tokens.admin, { fileSize: 2048, campaigns, ...extra }, headers)

// A schedule two days from now, written as the template asks (UTC here, so the text and the timestamp agree).
const later = Date.now() + 2 * 24 * 60 * 60 * 1000
const SCHEDULE = { schedule: new Date(later).toISOString().slice(0, 16).replace('T', ' '), scheduledAt: Math.floor(later / 60000) * 60000 }

const row = (extra = {}) => ({
  campaign_key: 'spring',
  campaign_name: 'Spring Sale',
  objective: 'promotion',
  ad_set_name: 'VIPs',
  email_subject: 'Hello {{contact_first_name}}',
  message: 'Hi {{contact_name}}, the sale starts today.',
  ...extra,
})

describe('bulk campaign upload: access and the file limit', () => {
  test('only admins reach the import endpoints', async () => {
    const body = { fileSize: 2048, rows: [row({ _row: 2 })] }
    assert.equal((await post('/v1/campaigns/import/check', fx.tokens.admin, body)).status, 200)
    assert.equal((await post('/v1/campaigns/import/check', fx.tokens.agentA, body)).status, 403)
    assert.equal((await post('/v1/campaigns/import', fx.tokens.agentA, { fileSize: 2048, campaigns: [{ rows: [row()] }] })).status, 403)
    assert.equal((await post('/v1/campaigns/import', fx.tokens.publicUser, { fileSize: 2048, campaigns: [{ rows: [row()] }] })).status, 403)
    assert.equal((await api().post('/v1/campaigns/import').send({})).status, 401)
    assert.equal(await Campaign.countDocuments(), 0)
  })

  test('a file over 1 MB is refused by the preview and by the import, and nothing is saved', async () => {
    const tooBig = await check([row()], { fileSize: MB + 1 })
    assert.equal(tooBig.status, 400)
    assert.equal(tooBig.body.message, 'Maximum file size: 1 MB.')
    const refused = await importGroups([{ rows: [row()] }], { fileSize: MB + 1 })
    assert.equal(refused.status, 400)
    assert.equal(refused.body.message, 'Maximum file size: 1 MB.')
    assert.equal(await Campaign.countDocuments(), 0)
    assert.equal(await AdSet.countDocuments(), 0)
    // Exactly 1 MB is allowed.
    assert.equal((await importGroups([{ rows: [row()] }], { fileSize: MB })).status, 200)
  })

  test('a request without a file size is refused', async () => {
    assert.equal((await post('/v1/campaigns/import/check', fx.tokens.admin, { rows: [row()] })).status, 400)
    assert.equal((await post('/v1/campaigns/import', fx.tokens.admin, { campaigns: [{ rows: [row()] }] })).status, 400)
  })
})

describe('bulk campaign upload: preview', () => {
  test('reports each row without saving anything', async () => {
    await Campaign.create({ name: 'Existing', objective: 'awareness' })
    const res = await check([
      row({ _row: 2 }),
      row({ _row: 3, campaign_name: 'Existing', campaign_key: 'old' }),
      row({ _row: 4, email_subject: '' }),
      row({ _row: 5, objective: 'sales' }),
      row({ _row: 6, ...SCHEDULE }),
      row({ _row: 7, schedule: '2000-01-01 10:00', scheduledAt: Date.UTC(2000, 0, 1, 10) }),
      row({ _row: 8, schedule: 'soon', scheduledAt: null }),
    ])
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(res.body.data.results, [
      { row: 2, reason: null, existing: false },
      { row: 3, reason: null, existing: true },
      { row: 4, reason: 'missing_subject', existing: false },
      { row: 5, reason: 'invalid_objective', existing: false },
      { row: 6, reason: null, existing: false },
      { row: 7, reason: 'schedule_in_past', existing: false },
      { row: 8, reason: 'invalid_schedule', existing: false },
    ])
    assert.equal(await Campaign.countDocuments(), 1)
    assert.equal(await AdSet.countDocuments(), 0)
  })
})

describe('bulk campaign upload: import', () => {
  test('rows with one campaign_key become one campaign with all its ad sets, as drafts with the default audience', async () => {
    const res = await importGroups([
      {
        rows: [
          row({ _row: 2, ad_set_name: 'VIPs' }),
          row({ _row: 3, ad_set_name: 'New customers', email_subject: 'Welcome', message: 'Glad to have you.', ...SCHEDULE }),
        ],
      },
      { rows: [row({ _row: 4, campaign_key: 'autumn', campaign_name: 'Autumn', objective: 'Follow Up', ad_set_name: 'All' })] },
    ])
    assert.equal(res.status, 200, res.body.message)
    const [spring, autumn] = res.body.data.results
    assert.deepEqual([spring.createdCampaign, spring.created, spring.skipped, spring.errors], [true, 2, 0, []])
    assert.deepEqual([autumn.createdCampaign, autumn.created, autumn.skipped], [true, 1, 0])

    assert.equal(await Campaign.countDocuments(), 2)
    const campaign = await Campaign.findById(spring.campaignId)
    assert.equal(campaign.name, 'Spring Sale')
    assert.equal(campaign.objective, 'promotion')
    assert.equal((await Campaign.findById(autumn.campaignId)).objective, 'follow-up')

    const adSets = await AdSet.find({ campaign: spring.campaignId }).sort({ createdAt: 1 })
    assert.deepEqual(adSets.map((adSet) => adSet.name), ['VIPs', 'New customers'])
    for (const adSet of adSets) {
      // The default audience: no tags, no company (every subscribed contact with an email once it is launched).
      assert.deepEqual([...adSet.audience.labels], [])
      assert.equal(adSet.audience.company, '')
      assert.equal(adSet.status, 'draft')
      assert.equal(adSet.startedAt, null)
      assert.equal(adSet.recipientsListedAt, null)
      assert.equal(adSet.stats.total, 0)
    }
    assert.equal(adSets[0].scheduledAt, null)
    assert.equal(adSets[1].scheduledAt.getTime(), SCHEDULE.scheduledAt)
    assert.equal(adSets[1].subject, 'Welcome')
    assert.equal(adSets[1].body, 'Glad to have you.')
  })

  test('audience columns in a file are ignored: the ad set still gets the default audience', async () => {
    const res = await importGroups([{ rows: [row({ audience_tags: 'vip, paid', audience: { labels: ['vip'], company: 'Acme' }, labels: ['x'] })] }])
    assert.equal(res.status, 200, res.body.message)
    const adSet = await AdSet.findOne()
    assert.deepEqual([...adSet.audience.labels], [])
    assert.equal(adSet.audience.company, '')
  })

  test('nothing is launched, scheduled with the sender or emailed', async () => {
    await Contact.create({ name: 'Ada', email: 'ada@example.com' })
    const res = await importGroups([{ rows: [row({ _row: 2 }), row({ _row: 3, ...SCHEDULE })] }])
    assert.equal(res.status, 200, res.body.message)
    assert.equal(await CampaignDelivery.countDocuments(), 0)
    assert.equal(await AdSet.countDocuments({ status: { $ne: 'draft' } }), 0)
    assert.equal(await AdSet.countDocuments({ startedAt: { $ne: null } }), 0)
  })

  test('a bad row is skipped with its spreadsheet line, the good rows are imported', async () => {
    const res = await importGroups([
      { rows: [row({ _row: 2 }), row({ _row: 3, message: '' }), row({ _row: 4, campaign_name: 'Another name' }), row({ _row: 5, ad_set_name: 'Second' })] },
    ])
    assert.equal(res.status, 200, res.body.message)
    const [result] = res.body.data.results
    assert.equal(result.created, 2)
    assert.equal(result.skipped, 2)
    assert.deepEqual(result.errors, [
      { row: 3, reason: 'missing_message' },
      { row: 4, reason: 'campaign_conflict' },
    ])
    assert.equal(await AdSet.countDocuments(), 2)
  })

  test('a group with no valid row creates no campaign', async () => {
    const res = await importGroups([{ rows: [row({ _row: 2, objective: '' })] }])
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data.results[0], {
      campaignId: null,
      createdCampaign: false,
      created: 0,
      skipped: 1,
      errors: [{ row: 2, reason: 'missing_objective' }],
    })
    assert.equal(await Campaign.countDocuments(), 0)
  })

  test('a later part of a big group adds to the campaign the first part created', async () => {
    const first = await importGroups([{ rows: [row({ _row: 2 })] }])
    const { campaignId } = first.body.data.results[0]
    const second = await importGroups([{ campaignId, rows: [row({ _row: 3, ad_set_name: 'Part two' })] }])
    assert.equal(second.status, 200, second.body.message)
    assert.deepEqual([second.body.data.results[0].campaignId, second.body.data.results[0].createdCampaign, second.body.data.results[0].created], [campaignId, false, 1])
    assert.equal(await Campaign.countDocuments(), 1)
    assert.equal(await AdSet.countDocuments({ campaign: campaignId }), 2)

    const missing = await importGroups([{ campaignId: '64b7f0c2a1b2c3d4e5f60718', rows: [row()] }])
    assert.equal(missing.status, 404)
  })

  test('the ad set limit of a campaign is kept, reported per row', async () => {
    const { maxAdSetsPerCampaign } = ctx.constant.campaign
    const full = Array.from({ length: maxAdSetsPerCampaign }, (_, index) => row({ _row: index + 2, ad_set_name: `Set ${index}` }))
    const first = await importGroups([{ rows: full }])
    assert.equal(first.body.data.results[0].created, maxAdSetsPerCampaign)
    const more = await importGroups([{ campaignId: first.body.data.results[0].campaignId, rows: [row({ _row: 99, ad_set_name: 'One too many' })] }])
    assert.equal(more.status, 200)
    assert.deepEqual(more.body.data.results[0].errors, [{ row: 99, reason: 'adset_limit_reached' }])
    assert.equal(await AdSet.countDocuments(), maxAdSetsPerCampaign)
  })

  test('the campaign limit of the workspace is kept, reported on every row of the group', async () => {
    const { maxCampaigns } = ctx.constant.campaign
    await Campaign.insertMany(Array.from({ length: maxCampaigns }, (_, index) => ({ name: `Campaign ${index}`, objective: 'awareness' })))
    const res = await importGroups([{ rows: [row({ _row: 2 }), row({ _row: 3, ad_set_name: 'Two' })] }])
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(res.body.data.results[0].errors, [
      { row: 2, reason: 'campaign_limit_reached' },
      { row: 3, reason: 'campaign_limit_reached' },
    ])
    assert.equal(await Campaign.countDocuments(), maxCampaigns)
    assert.equal(await AdSet.countDocuments(), 0)
  })

  test('a retried request (same Idempotency-Key) is replayed, not imported twice', async () => {
    const headers = { 'Idempotency-Key': 'import-test-key-0001' }
    const body = [{ rows: [row({ _row: 2 })] }]
    const first = await importGroups(body, {}, headers)
    const again = await importGroups(body, {}, headers)
    assert.equal(first.status, 200, first.body.message)
    assert.equal(again.status, 200)
    assert.deepEqual(again.body.data, first.body.data)
    assert.equal(await Campaign.countDocuments(), 1)
    assert.equal(await AdSet.countDocuments(), 1)
  })
})

describe('regular campaign forms are unchanged', () => {
  test('the New Ad Set form still saves audience tags, and the audience count still works', async () => {
    const campaign = (await post('/v1/campaigns/save', fx.tokens.admin, { name: 'Manual', objective: 'promotion' })).body.data
    await Contact.create({ name: 'Ada', email: 'ada@example.com', labels: ['VIP'] })
    const saved = await post('/v1/ad-sets/save', fx.tokens.admin, {
      campaignId: campaign.id,
      name: 'Tagged',
      audience: { labels: ['VIP, Paid'], company: '' },
      subject: 'Hi',
      body: 'Hello',
    })
    assert.equal(saved.status, 201, saved.body.message)
    assert.deepEqual(saved.body.data.audience.labels, ['vip', 'paid'])
    const count = await post('/v1/ad-sets/audience', fx.tokens.admin, { audience: { labels: ['vip'], company: '' } })
    assert.equal(count.body.data.count, 1)

    // Saved with no tags the form's audience is the same default the import uses.
    const plain = await post('/v1/ad-sets/save', fx.tokens.admin, { campaignId: campaign.id, name: 'Plain', subject: 'Hi', body: 'Hello' })
    assert.deepEqual(plain.body.data.audience, { labels: [], company: '' })
  })
})
