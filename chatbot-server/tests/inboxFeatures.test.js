// REST tests for the inbox features added on top of messaging: tags and urgency on conversations, first-reply /
// resolution timestamps, the visitor's chat rating, quick replies and Insights (reports + CSV export).
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let QuickReply

before(async () => {
  ctx = await startTestServer()
  QuickReply = (await ctx.load('models/quickReply.model.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await QuickReply.deleteMany({})
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const visitor = (key) => ({ 'X-Visitor-Token': ctx.helper.generateVisitorToken(fx.ids[key]) })
const post = (path, token, body) => api().post(path).set(as(token)).send(body)

describe('conversation tags', () => {
  test('agent tags their conversation: trimmed, lower-cased, de-duplicated, pushed back in the list', async () => {
    const res = await post('/v1/conversations/labels', fx.tokens.agentA, { conversationId: fx.ids.ofA, labels: [' Billing ', 'billing', 'VIP', 'refund-request'] })
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(res.body.data.labels, ['billing', 'vip', 'refund-request'])
    const list = await api().get('/v1/conversations/list').set(as(fx.tokens.agentA))
    assert.deepEqual(list.body.data.conversations.find((c) => c.id === fx.ids.ofA).labels, ['billing', 'vip', 'refund-request'])
  })

  test('an empty list clears the tags; queue conversations can be tagged too', async () => {
    await post('/v1/conversations/labels', fx.tokens.agentA, { conversationId: fx.ids.queue, labels: ['new'] })
    const res = await post('/v1/conversations/labels', fx.tokens.agentA, { conversationId: fx.ids.queue, labels: [] })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data.labels, [])
  })

  test('bad tag lists are rejected', async () => {
    const tooMany = Array.from({ length: 11 }, (_, index) => `tag${index}`)
    for (const labels of [tooMany, ['x'.repeat(31)], ['<script>'], ['a,b'], [''], 'vip', undefined, [{ $ne: 1 }]]) {
      const res = await post('/v1/conversations/labels', fx.tokens.agentA, { conversationId: fx.ids.ofA, labels })
      assert.equal(res.status, 400, JSON.stringify(labels))
    }
  })

  test('access rules apply: foreign conversation 404, public user 403, no token 401', async () => {
    assert.equal((await post('/v1/conversations/labels', fx.tokens.agentA, { conversationId: fx.ids.ofB, labels: ['x'] })).status, 404)
    assert.equal((await post('/v1/conversations/labels', fx.tokens.publicUser, { conversationId: fx.ids.ofA, labels: ['x'] })).status, 403)
    assert.equal((await api().post('/v1/conversations/labels').send({ conversationId: fx.ids.ofA, labels: ['x'] })).status, 401)
    const saved = await ctx.models.Conversation.findById(fx.ids.ofB)
    assert.deepEqual(saved.labels, [])
  })
})

describe('conversation urgency', () => {
  test('defaults to none and can be changed by agents and admins', async () => {
    const list = await api().get('/v1/conversations/list').set(as(fx.tokens.agentA))
    assert.ok(list.body.data.conversations.every((c) => c.priority === 'none'))
    for (const [token, priority] of [[fx.tokens.agentA, 'urgent'], [fx.tokens.admin, 'low']]) {
      const res = await post('/v1/conversations/priority', token, { conversationId: fx.ids.ofA, priority })
      assert.equal(res.status, 200)
      assert.equal(res.body.data.priority, priority)
    }
  })

  test('unknown urgency 400, foreign conversation 404', async () => {
    assert.equal((await post('/v1/conversations/priority', fx.tokens.agentA, { conversationId: fx.ids.ofA, priority: 'critical' })).status, 400)
    assert.equal((await post('/v1/conversations/priority', fx.tokens.agentA, { conversationId: fx.ids.ofB, priority: 'high' })).status, 404)
  })
})

describe('conversations from Meta ads', () => {
  test('the list carries adReferral, filters by ad id, and the overview lists the ads', async () => {
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { adReferral: { adId: 'ad-1', adTitle: 'Summer sale', source: 'ADS' } })
    const list = await api().get('/v1/conversations/list').set(as(fx.tokens.admin))
    assert.equal(list.body.data.conversations.find((c) => c.id === fx.ids.ofA).adReferral.adTitle, 'Summer sale')

    const filtered = await api().get('/v1/conversations/list').query({ ad: 'ad-1' }).set(as(fx.tokens.admin))
    assert.deepEqual(filtered.body.data.conversations.map((c) => c.id), [fx.ids.ofA])
    const none = await api().get('/v1/conversations/list').query({ ad: 'other' }).set(as(fx.tokens.admin))
    assert.equal(none.body.data.conversations.length, 0)

    const overview = await api().get('/v1/conversations/overview').set(as(fx.tokens.admin))
    assert.deepEqual(overview.body.data.ads, [{ adId: 'ad-1', adTitle: 'Summer sale', conversations: 1 }])
  })

  test('an agent cannot reach another agent\'s ad conversation through the filter', async () => {
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { adReferral: { adId: 'ad-2', adTitle: 'B ad' } })
    const list = await api().get('/v1/conversations/list').query({ ad: 'ad-2' }).set(as(fx.tokens.agentA))
    assert.equal(list.body.data.conversations.length, 0)
    const overview = await api().get('/v1/conversations/overview').set(as(fx.tokens.agentA))
    assert.deepEqual(overview.body.data.ads, [])
  })
})

describe('first reply and resolution timestamps', () => {
  test('firstReplyAt is set by the first public reply only (notes do not count, later replies do not move it)', async () => {
    await post('/v1/conversations/send-message', fx.tokens.agentA, { conversationId: fx.ids.ofA, text: 'note', isPrivate: true })
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).firstReplyAt, null)
    await post('/v1/conversations/send-message', fx.tokens.agentA, { conversationId: fx.ids.ofA, text: 'first' })
    const first = (await ctx.models.Conversation.findById(fx.ids.ofA)).firstReplyAt
    assert.ok(first instanceof Date)
    await post('/v1/conversations/send-message', fx.tokens.agentA, { conversationId: fx.ids.ofA, text: 'second' })
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).firstReplyAt.getTime(), first.getTime())
  })

  test('resolvedAt follows the status, and a visitor message reopens and clears it', async () => {
    await post('/v1/conversations/status', fx.tokens.agentA, { conversationId: fx.ids.ofA, status: 'resolved' })
    assert.ok((await ctx.models.Conversation.findById(fx.ids.ofA)).resolvedAt instanceof Date)
    await api().post('/v1/widget/chat/messages').set(visitor('ofA')).send({ text: 'back again' })
    const reopened = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(reopened.status, 'open')
    assert.equal(reopened.resolvedAt, null)
  })
})

describe('visitor chat rating', () => {
  const rate = (key, body) => api().post('/v1/widget/chat/rating').set(visitor(key)).send(body)

  test('only after the chat is resolved, once per resolution', async () => {
    assert.equal((await rate('ofA', { score: 5 })).status, 409)

    await post('/v1/conversations/status', fx.tokens.agentA, { conversationId: fx.ids.ofA, status: 'resolved' })
    const chat = await api().get('/v1/widget/chat').set(visitor('ofA'))
    assert.equal(chat.body.data.canRate, true)

    const res = await rate('ofA', { score: 4, comment: '  Quick and kind  ' })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.canRate, false)
    assert.deepEqual(res.body.data.rating, { score: 4, comment: 'Quick and kind' })
    assert.equal((await rate('ofA', { score: 1 })).status, 409)

    // Reopened and resolved again: a new rating is allowed and replaces the old one.
    await api().post('/v1/widget/chat/messages').set(visitor('ofA')).send({ text: 'one more question' })
    assert.equal((await rate('ofA', { score: 2 })).status, 409)
    await post('/v1/conversations/status', fx.tokens.agentA, { conversationId: fx.ids.ofA, status: 'resolved' })
    assert.equal((await rate('ofA', { score: 5 })).status, 200)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).rating.score, 5)
  })

  test('agents see the rating on the conversation', async () => {
    await post('/v1/conversations/status', fx.tokens.agentA, { conversationId: fx.ids.ofA, status: 'resolved' })
    await rate('ofA', { score: 3, comment: 'ok' })
    const list = await api().get('/v1/conversations/list').set(as(fx.tokens.agentA))
    assert.equal(list.body.data.conversations.find((c) => c.id === fx.ids.ofA).rating.score, 3)
  })

  test('invalid ratings and missing / foreign tokens are rejected', async () => {
    await post('/v1/conversations/status', fx.tokens.admin, { conversationId: fx.ids.ofA, status: 'resolved' })
    for (const body of [{ score: 0 }, { score: 6 }, { score: 3.5 }, { score: 'great' }, {}, { score: 3, comment: 'x'.repeat(501) }]) {
      assert.equal((await rate('ofA', body)).status, 400, JSON.stringify(body).slice(0, 40))
    }
    assert.equal((await api().post('/v1/widget/chat/rating').send({ score: 5 })).status, 401)
    // An agent token is not a visitor token.
    assert.equal((await api().post('/v1/widget/chat/rating').set('X-Visitor-Token', fx.tokens.agentA).send({ score: 5 })).status, 401)
  })
})

describe('quick replies', () => {
  const save = (token, body) => post('/v1/quick-replies/save', token, body)

  test('admin creates, edits and deletes; agents can read them', async () => {
    const created = await save(fx.tokens.admin, { shortcut: '/Refund-Policy', text: 'Hi {{contact_first_name}}, refunds take 5 days.' })
    assert.equal(created.status, 201, created.body.message)
    assert.equal(created.body.data.shortcut, 'refund-policy')
    assert.equal(created.body.data.updatedBy, undefined)

    const updated = await save(fx.tokens.admin, { id: created.body.data.id, shortcut: 'refund', text: 'Updated' })
    assert.equal(updated.status, 200)
    assert.equal(updated.body.data.shortcut, 'refund')

    const list = await api().get('/v1/quick-replies').set(as(fx.tokens.agentA))
    assert.equal(list.status, 200)
    assert.deepEqual(list.body.data.map((reply) => [reply.shortcut, reply.text]), [['refund', 'Updated']])

    assert.equal((await post('/v1/quick-replies/delete', fx.tokens.admin, { id: created.body.data.id })).status, 200)
    // Wait out the duplicate-submit cooldown (middleware/duplicateGuard.js), otherwise the repeat is a 409.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    assert.equal((await post('/v1/quick-replies/delete', fx.tokens.admin, { id: created.body.data.id })).status, 404)
  })

  test('shortcuts are unique and well-formed', async () => {
    assert.equal((await save(fx.tokens.admin, { shortcut: 'hello', text: 'Hi!' })).status, 201)
    assert.equal((await save(fx.tokens.admin, { shortcut: 'HELLO', text: 'Again' })).status, 409)
    for (const shortcut of ['a', 'has space', '-start', 'x'.repeat(31), 'émoji', '']) {
      assert.equal((await save(fx.tokens.admin, { shortcut, text: 'Hi' })).status, 400, shortcut)
    }
    assert.equal((await save(fx.tokens.admin, { shortcut: 'long', text: 'x'.repeat(2001) })).status, 400)
  })

  test('agents and public users cannot change quick replies; signed-out callers cannot read them', async () => {
    assert.equal((await save(fx.tokens.agentA, { shortcut: 'mine', text: 'Hi' })).status, 403)
    assert.equal((await post('/v1/quick-replies/delete', fx.tokens.agentA, { id: '0123456789abcdef01234567' })).status, 403)
    assert.equal((await api().get('/v1/quick-replies').set(as(fx.tokens.publicUser))).status, 403)
    assert.equal((await api().get('/v1/quick-replies')).status, 401)
  })
})

describe('insights', () => {
  const at = (iso) => new Date(iso)

  /** Replaces the fixture conversations with a known data set (dates fixed, so the numbers are exact). */
  const seedReport = async () => {
    await ctx.models.Conversation.deleteMany({})
    const contact = await ctx.models.Contact.create({ name: '=HYPERLINK("http://evil")', email: 'evil@customer.io' })
    const base = { contact: contact._id }
    await ctx.models.Conversation.insertMany(
      [
        // 10:00 UTC on 2026-03-01: replied after 60 s, resolved after 1 h, rated 5.
        {
          ...base, inbox: 'Website', assignee: fx.users.agentA._id, assigneeName: 'Agent A', labels: ['billing', 'vip'], priority: 'high',
          status: 'resolved', createdAt: at('2026-03-01T10:00:00Z'), firstReplyAt: at('2026-03-01T10:01:00Z'),
          resolvedAt: at('2026-03-01T11:00:00Z'), rating: { score: 5, comment: 'great', ratedAt: at('2026-03-01T11:05:00Z') },
        },
        // 2026-03-02: replied after 180 s, resolved after 3 h, rated 2.
        {
          ...base, inbox: 'Website', assignee: fx.users.agentA._id, assigneeName: 'Agent A', labels: ['billing'],
          status: 'resolved', createdAt: at('2026-03-02T10:00:00Z'), firstReplyAt: at('2026-03-02T10:03:00Z'),
          resolvedAt: at('2026-03-02T13:00:00Z'), rating: { score: 2, comment: '', ratedAt: at('2026-03-02T13:10:00Z') },
        },
        // 2026-03-02 23:30 UTC (= 2026-03-03 05:00 in IST): first public reply after 120 s.
        {
          ...base, inbox: 'Messenger', assignee: fx.users.agentB._id, assigneeName: 'Agent B', status: 'open',
          createdAt: at('2026-03-02T23:30:00Z'), firstReplyAt: at('2026-03-02T23:32:00Z'),
        },
        // Unassigned, pending, no reply.
        { ...base, inbox: 'Website', status: 'pending', createdAt: at('2026-03-03T09:00:00Z') },
        // Outside the range.
        { ...base, inbox: 'Website', status: 'open', createdAt: at('2026-02-20T09:00:00Z') },
      ].map((conversation) => ({ ...conversation, updatedAt: conversation.createdAt, lastMessageAt: conversation.createdAt })),
      { timestamps: false },
    )
  }
  const overview = (query, token = fx.tokens.admin) => api().get('/v1/reports/overview').query(query).set(as(token))

  test('totals, timings, ratings and breakdowns for a UTC range', async () => {
    await seedReport()
    const res = await overview({ from: '2026-03-01', to: '2026-03-03' })
    assert.equal(res.status, 200, res.body.message)
    const report = res.body.data

    assert.deepEqual(report.range, { from: '2026-03-01', to: '2026-03-03', tzOffset: 0 })
    assert.deepEqual(report.totals, { conversations: 4, open: 1, pending: 1, snoozed: 0, resolved: 2, unassigned: 1, resolvedInRange: 2 })
    assert.deepEqual(report.firstReply, { median: 120, average: 120, count: 3 })
    assert.deepEqual(report.resolution, { median: 7200, average: 7200, count: 2 })
    assert.deepEqual(report.rating, { average: 3.5, count: 2, distribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 }, responseRate: 100 })
    // The last field is the median first reply (seconds) of that day's chats: 60 s; 180 s and 120 s; none answered.
    assert.deepEqual(report.daily, [
      { date: '2026-03-01', created: 1, resolved: 1, firstReplyMedian: 60 },
      { date: '2026-03-02', created: 2, resolved: 1, firstReplyMedian: 150 },
      { date: '2026-03-03', created: 1, resolved: 0, firstReplyMedian: null },
    ])
    assert.deepEqual(
      report.teammates.map(({ label, conversations, resolved, firstReplyMedian, ratingAverage }) => [label, conversations, resolved, firstReplyMedian, ratingAverage]),
      [
        ['Agent A', 2, 2, 120, 3.5],
        ['Agent B', 1, 0, 120, null],
      ],
    )
    assert.deepEqual(report.channels.map(({ label, conversations }) => [label, conversations]), [['Website', 3], ['Messenger', 1]])
    assert.deepEqual(report.tags.map(({ label, conversations }) => [label, conversations]), [['billing', 2], ['vip', 1]])
    assert.deepEqual(report.priorities.find((row) => row.priority === 'high'), { priority: 'high', conversations: 1 })
  })

  test('days follow the viewer\'s time zone', async () => {
    await seedReport()
    // India is UTC+5:30, so getTimezoneOffset() is -330: the 23:30 UTC chat belongs to 2026-03-03 there.
    const res = await overview({ from: '2026-03-02', to: '2026-03-03', tzOffset: -330 })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data.daily.map(({ date, created }) => [date, created]), [['2026-03-02', 1], ['2026-03-03', 2]])
  })

  test('says when the numbers were worked out', async () => {
    const before = Date.now()
    const res = await overview({})
    assert.ok(res.body.data.generatedAt >= before && res.body.data.generatedAt <= Date.now())
  })

  test('counts snoozed chats in the totals', async () => {
    await seedReport()
    const contact = await ctx.models.Contact.findOne({})
    await ctx.models.Conversation.create({ contact: contact._id, inbox: 'Website', status: 'snoozed', snoozedUntil: new Date('2026-03-09T09:00:00Z'), createdAt: new Date('2026-03-02T12:00:00Z') })
    const { totals } = (await overview({ from: '2026-03-01', to: '2026-03-03' })).body.data
    assert.equal(totals.conversations, 5)
    assert.equal(totals.snoozed, 1)
  })

  test('also gives the headline numbers of the period just before, to show change', async () => {
    await seedReport()
    // 2 days (2026-03-02 .. 03-03), so the previous period is the 2 days before: 2026-02-28 .. 03-01.
    const { previous } = (await overview({ from: '2026-03-02', to: '2026-03-03' })).body.data
    assert.deepEqual(previous, {
      from: '2026-02-28',
      to: '2026-03-01',
      conversations: 1,
      resolvedInRange: 1,
      firstReplyMedian: 60,
      resolutionMedian: 3600,
      ratingAverage: 5,
      ratingCount: 1,
    })
  })

  test('a period with nothing before it has empty headline numbers, not errors', async () => {
    await seedReport()
    const { previous } = (await overview({ from: '2026-03-01', to: '2026-03-03' })).body.data
    assert.deepEqual(previous, {
      from: '2026-02-26',
      to: '2026-02-28',
      conversations: 0,
      resolvedInRange: 0,
      firstReplyMedian: null,
      resolutionMedian: null,
      ratingAverage: null,
      ratingCount: 0,
    })
  })

  test('shows when customers write: a weekday x hour grid (Sunday first) in the viewer\'s time zone', async () => {
    await seedReport()
    const grid = (hours) => hours.flatMap((row, day) => row.map((count, hour) => (count ? [day, hour, count] : null))).filter(Boolean)
    // UTC: Sunday 2026-03-01 10:00, Monday 03-02 10:00 and 23:30, Tuesday 03-03 09:00.
    const utc = (await overview({ from: '2026-03-01', to: '2026-03-03' })).body.data.hours
    assert.equal(utc.length, 7)
    assert.ok(utc.every((row) => row.length === 24))
    assert.deepEqual(grid(utc), [[0, 10, 1], [1, 10, 1], [1, 23, 1], [2, 9, 1]])
    // India (UTC+5:30, offset -330): 15:30 Sunday, 15:30 Monday, 05:00 Tuesday, 14:30 Tuesday.
    const india = (await overview({ from: '2026-03-01', to: '2026-03-03', tzOffset: -330 })).body.data.hours
    assert.deepEqual(grid(india), [[0, 15, 1], [1, 15, 1], [2, 5, 1], [2, 14, 1]])
  })

  test('first replies by hour of the day: chats started, median first reply (null when unanswered), in the viewer time zone', async () => {
    await seedReport()
    const used = (hourly) => hourly.filter((slot) => slot.created).map((slot) => [slot.hour, slot.created, slot.firstReplyMedian])
    const utc = (await overview({ from: '2026-03-01', to: '2026-03-03' })).body.data.hourly
    assert.equal(utc.length, 24)
    assert.deepEqual(used(utc), [[9, 1, null], [10, 2, 120], [23, 1, 120]])
    const india = (await overview({ from: '2026-03-01', to: '2026-03-03', tzOffset: -330 })).body.data.hourly
    assert.deepEqual(used(india), [[5, 1, 120], [14, 1, null], [15, 2, 120]])
  })

  test('defaults to the last 30 days', async () => {
    const res = await overview({})
    assert.equal(res.status, 200)
    assert.equal(res.body.data.daily.length, 30)
    assert.equal(res.body.data.range.to, new Date().toISOString().slice(0, 10))
    assert.equal(res.body.data.totals.conversations, 5)
  })

  test('invalid ranges are rejected', async () => {
    const bad = [
      { from: '2026-03-05', to: '2026-03-01' },
      { from: '2026-02-31' },
      { from: '03/01/2026' },
      { from: '2024-01-01', to: '2026-01-01' },
      { from: '2020-01-01' },
      { tzOffset: 1000 },
      { tzOffset: 'abc' },
    ]
    for (const query of bad) {
      assert.equal((await overview(query)).status, 400, JSON.stringify(query))
    }
  })

  test('admin only: agents 403, public users 403, signed out 401 — for overview and export', async () => {
    for (const path of ['/v1/reports/overview', '/v1/reports/export']) {
      assert.equal((await api().get(path).set(as(fx.tokens.agentA))).status, 403)
      assert.equal((await api().get(path).set(as(fx.tokens.publicUser))).status, 403)
      assert.equal((await api().get(path)).status, 401)
    }
  })

  test('CSV export: one row per conversation, formula-like text neutralised', async () => {
    await seedReport()
    const res = await api().get('/v1/reports/export').query({ from: '2026-03-01', to: '2026-03-03' }).set(as(fx.tokens.admin))
    assert.equal(res.status, 200)
    assert.match(res.headers['content-type'], /^text\/csv/)
    assert.equal(res.headers['content-disposition'], 'attachment; filename="insights-2026-03-01-to-2026-03-03.csv"')
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n')
    assert.equal(lines.length, 5)
    assert.ok(lines[0].startsWith('"conversation_id","created_at","channel"'))
    assert.ok(lines[1].includes(`"'=HYPERLINK(""http://evil"")"`), lines[1])
    assert.ok(lines[1].includes('"billing; vip"'))
    assert.ok(lines[1].includes('"60","3600","5","great"'), lines[1])
    assert.ok(!res.text.includes('"=HYPERLINK'))
  })
})
