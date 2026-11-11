// Unit tests for the bulk campaign upload rules (helpers/campaignImport.js) and its request schemas (validations/schemas.js). No
// database or server needed. Run with `npm test`.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { NO_AUDIENCE, cleanImportRow, normalizeObjective, rowNumberOf } from '../helpers/campaignImport.js'
import constant from '../helpers/constant.js'
import validation from '../validations/schemas.js'

// A fixed "now" and a schedule one day later, written the way the template asks and as the browser would turn it into a timestamp.
const NOW = Date.UTC(2030, 0, 10, 12, 0)
const goodRow = (extra = {}) => ({
  campaign_key: 'Spring-Sale',
  campaign_name: 'Spring Sale',
  objective: 'promotion',
  ad_set_name: 'VIPs',
  email_subject: 'Hello {{contact_first_name}}',
  message: 'Hi {{contact_name}}, the sale starts today.',
  ...extra,
})
// 2030-01-11 09:30 in Asia/Kolkata (UTC+5:30): the browser sends the real instant, the text stays as typed.
const IST_SCHEDULE = { schedule: '2030-01-11 09:30', scheduledAt: Date.UTC(2030, 0, 11, 4, 0) }

describe('cleanImportRow', () => {
  test('accepts a complete row without a schedule and gives no audience data', () => {
    const { fields, reason } = cleanImportRow(goodRow(), NOW)
    assert.equal(reason, undefined)
    assert.deepEqual(fields, {
      key: 'spring-sale',
      campaignName: 'Spring Sale',
      objective: 'promotion',
      adSetName: 'VIPs',
      subject: 'Hello {{contact_first_name}}',
      body: 'Hi {{contact_name}}, the sale starts today.',
      scheduledAt: null,
    })
    // Whatever else a file carries (an old audience_tags column, say) never reaches the result.
    const withTags = cleanImportRow(goodRow({ audience_tags: 'vip, paid', audience: { labels: ['vip'] }, tags: 'x' }), NOW).fields
    assert.deepEqual(Object.keys(withTags).sort(), ['adSetName', 'body', 'campaignName', 'key', 'objective', 'scheduledAt', 'subject'])
    assert.deepEqual(NO_AUDIENCE, { labels: [], company: '' })
  })

  test('requires every column except the schedule, in column order', () => {
    const cases = [
      ['campaign_key', 'missing_campaign_key'],
      ['campaign_name', 'missing_campaign_name'],
      ['objective', 'missing_objective'],
      ['ad_set_name', 'missing_ad_set_name'],
      ['email_subject', 'missing_subject'],
      ['message', 'missing_message'],
    ]
    for (const [column, expected] of cases) {
      assert.equal(cleanImportRow(goodRow({ [column]: '' }), NOW).reason, expected, column)
      assert.equal(cleanImportRow(goodRow({ [column]: '   ' }), NOW).reason, expected, `${column} (blank)`)
      assert.equal(cleanImportRow(goodRow({ [column]: undefined }), NOW).reason, expected, `${column} (missing)`)
    }
    assert.equal(cleanImportRow(goodRow({ schedule: '' }), NOW).reason, undefined)
  })

  test('refuses text over the existing limits instead of cutting it', () => {
    const { nameMaxLength, subjectMaxLength, bodyMaxLength } = constant.campaign
    assert.equal(cleanImportRow(goodRow({ campaign_key: 'k'.repeat(constant.campaignImport.keyMax + 1) }), NOW).reason, 'campaign_key_too_long')
    assert.equal(cleanImportRow(goodRow({ campaign_name: 'n'.repeat(nameMaxLength + 1) }), NOW).reason, 'campaign_name_too_long')
    assert.equal(cleanImportRow(goodRow({ ad_set_name: 'n'.repeat(nameMaxLength + 1) }), NOW).reason, 'ad_set_name_too_long')
    assert.equal(cleanImportRow(goodRow({ email_subject: 's'.repeat(subjectMaxLength + 1) }), NOW).reason, 'subject_too_long')
    assert.equal(cleanImportRow(goodRow({ message: 'm'.repeat(bodyMaxLength + 1) }), NOW).reason, 'message_too_long')
    // Exactly at the limit is fine.
    assert.equal(cleanImportRow(goodRow({ message: 'm'.repeat(bodyMaxLength), email_subject: 's'.repeat(subjectMaxLength) }), NOW).reason, undefined)
  })

  test('reads the objective forgivingly but only accepts the four real ones', () => {
    assert.equal(normalizeObjective('Promotion'), 'promotion')
    assert.equal(normalizeObjective(' AWARENESS '), 'awareness')
    assert.equal(normalizeObjective('follow up'), 'follow-up')
    assert.equal(normalizeObjective('follow_up'), 'follow-up')
    assert.equal(normalizeObjective('followup'), 'follow-up')
    assert.equal(normalizeObjective('announcement'), 'announcement')
    assert.equal(normalizeObjective('sales'), null)
    assert.equal(normalizeObjective(''), null)
    assert.equal(cleanImportRow(goodRow({ objective: 'sales' }), NOW).reason, 'invalid_objective')
    assert.equal(cleanImportRow(goodRow({ objective: 'Follow Up' }), NOW).fields.objective, 'follow-up')
  })

  test('validates the optional schedule: format, real date, future', () => {
    assert.equal(cleanImportRow(goodRow(IST_SCHEDULE), NOW).fields.scheduledAt, IST_SCHEDULE.scheduledAt)
    // "T" instead of the space is fine.
    assert.equal(cleanImportRow(goodRow({ ...IST_SCHEDULE, schedule: '2030-01-11T09:30' }), NOW).reason, undefined)
    const bad = (extra) => cleanImportRow(goodRow(extra), NOW).reason
    assert.equal(bad({ schedule: '11/01/2030 09:30', scheduledAt: IST_SCHEDULE.scheduledAt }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-01-11', scheduledAt: IST_SCHEDULE.scheduledAt }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-02-31 10:00', scheduledAt: IST_SCHEDULE.scheduledAt }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-01-11 25:00', scheduledAt: IST_SCHEDULE.scheduledAt }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-01-11 09:75', scheduledAt: IST_SCHEDULE.scheduledAt }), 'invalid_schedule')
    assert.equal(bad({ schedule: 'next tuesday', scheduledAt: null }), 'invalid_schedule')
    // The browser could not read it (no timestamp), or sent a timestamp that is not this text in any time zone.
    assert.equal(bad({ schedule: '2030-01-11 09:30', scheduledAt: null }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-01-11 09:30' }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-01-11 09:30', scheduledAt: Date.UTC(2031, 5, 1) }), 'invalid_schedule')
    assert.equal(bad({ schedule: '2030-01-11 09:30', scheduledAt: '1893490200000' }), 'invalid_schedule')
    // In the past (or right now) is refused, like the New Ad Set form and launching.
    assert.equal(bad({ schedule: '2030-01-10 09:30', scheduledAt: Date.UTC(2030, 0, 10, 4, 0) }), 'schedule_in_past')
    assert.equal(bad({ schedule: '2030-01-10 12:00', scheduledAt: NOW }), 'schedule_in_past')
  })

  test('numbers a row by its spreadsheet line', () => {
    assert.equal(rowNumberOf({ _row: 7 }, 0), 7)
    assert.equal(rowNumberOf({}, 0), 2)
    assert.equal(rowNumberOf({ _row: 0 }, 3), 5)
    assert.equal(rowNumberOf({ _row: '9' }, 1), 3)
  })
})

describe('bulk upload request schemas', () => {
  const MB = 1024 * 1024
  const message = async (schema, body) => {
    try {
      await schema.validate(body, { abortEarly: false, stripUnknown: true })
      return null
    } catch (error) {
      return error.errors[0]
    }
  }

  test('the preview and the import refuse a file over 1 MB with a clear message', async () => {
    const check = { rows: [goodRow()] }
    const imp = { campaigns: [{ rows: [goodRow()] }] }
    assert.equal(await message(validation.checkCampaignImport, { ...check, fileSize: MB }), null)
    assert.equal(await message(validation.checkCampaignImport, { ...check, fileSize: MB + 1 }), 'Maximum file size: 1 MB.')
    assert.equal(await message(validation.importCampaigns, { ...imp, fileSize: MB }), null)
    assert.equal(await message(validation.importCampaigns, { ...imp, fileSize: MB + 1 }), 'Maximum file size: 1 MB.')
    assert.equal(await message(validation.importCampaigns, { ...imp, fileSize: 5 * MB }), 'Maximum file size: 1 MB.')
  })

  test('the file size is required, whole and not empty', async () => {
    const check = { rows: [goodRow()] }
    assert.ok(await message(validation.checkCampaignImport, check))
    assert.ok(await message(validation.checkCampaignImport, { ...check, fileSize: 0 }))
    assert.ok(await message(validation.checkCampaignImport, { ...check, fileSize: -1 }))
    assert.ok(await message(validation.checkCampaignImport, { ...check, fileSize: 10.5 }))
    assert.ok(await message(validation.checkCampaignImport, { ...check, fileSize: 'big' }))
  })

  test('limits the rows per request and each campaign group', async () => {
    const rows = (count) => Array.from({ length: count }, (_, index) => goodRow({ _row: index + 2 }))
    const { maxRowsPerRequest } = constant.campaignImport
    assert.equal(await message(validation.checkCampaignImport, { fileSize: 100, rows: rows(maxRowsPerRequest) }), null)
    assert.ok(await message(validation.checkCampaignImport, { fileSize: 100, rows: rows(maxRowsPerRequest + 1) }))
    assert.ok(await message(validation.checkCampaignImport, { fileSize: 100, rows: [] }))
    assert.ok(await message(validation.checkCampaignImport, { fileSize: 100, rows: ['text'] }))

    const group = (count, extra = {}) => ({ rows: rows(count), ...extra })
    assert.equal(await message(validation.importCampaigns, { fileSize: 100, campaigns: [group(constant.campaign.maxAdSetsPerCampaign)] }), null)
    assert.ok(await message(validation.importCampaigns, { fileSize: 100, campaigns: [group(constant.campaign.maxAdSetsPerCampaign + 1)] }))
    // Ten groups of twenty is 200 rows: fine; one more group is over the per-request total.
    const full = Array.from({ length: 10 }, () => group(20))
    assert.equal(await message(validation.importCampaigns, { fileSize: 100, campaigns: full }), null)
    assert.ok(await message(validation.importCampaigns, { fileSize: 100, campaigns: [...full, group(1)] }))
    assert.ok(await message(validation.importCampaigns, { fileSize: 100, campaigns: [] }))
    assert.ok(await message(validation.importCampaigns, { fileSize: 100, campaigns: [group(1, { campaignId: 'not-an-id' })] }))
    assert.equal(await message(validation.importCampaigns, { fileSize: 100, campaigns: [group(1, { campaignId: '64b7f0c2a1b2c3d4e5f60718' })] }), null)
  })

  test('the request schemas have no audience field at all', async () => {
    const check = await validation.checkCampaignImport.validate({ fileSize: 10, rows: [goodRow()], audience: { labels: ['vip'] }, audience_tags: 'vip' }, { stripUnknown: true })
    assert.deepEqual(Object.keys(check).sort(), ['fileSize', 'rows'])
    const imp = await validation.importCampaigns.validate({ fileSize: 10, audience_tags: 'vip', campaigns: [{ audience: { labels: ['vip'] }, audience_tags: 'vip', rows: [goodRow()] }] }, { stripUnknown: true })
    assert.deepEqual(Object.keys(imp).sort(), ['campaigns', 'fileSize'])
    assert.deepEqual(Object.keys(imp.campaigns[0]), ['rows'])
  })

  test('the New Ad Set form schema still takes audience tags', async () => {
    const saved = await validation.saveAdSet.validate(
      { campaignId: '64b7f0c2a1b2c3d4e5f60718', name: 'VIPs', audience: { labels: ['VIP, Paid'], company: 'Acme' }, subject: 's', body: 'b' },
      { stripUnknown: true },
    )
    assert.deepEqual(saved.audience, { labels: ['vip', 'paid'], company: 'Acme' })
    const none = await validation.saveAdSet.validate({ campaignId: '64b7f0c2a1b2c3d4e5f60718', name: 'x', subject: 's', body: 'b' }, { stripUnknown: true })
    assert.deepEqual(none.audience, NO_AUDIENCE)
  })
})
