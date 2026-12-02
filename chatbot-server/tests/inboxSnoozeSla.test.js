// REST tests for snooze and SLA targets on conversations. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let wakeSnoozed

before(async () => {
  ctx = await startTestServer()
  ;({ wakeSnoozed } = await ctx.load('services/snoozeService.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await saveSla({ enabled: false, firstResponseMinutes: 15, resolutionMinutes: 60 })
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const visitor = (key) => ({ 'X-Visitor-Token': ctx.helper.generateVisitorToken(fx.ids[key]) })
const post = (path, token, body) => api().post(path).set(as(token)).send(body)
const list = (token, query = {}) => api().get('/v1/conversations/list').query(query).set(as(token))
const idsOf = (res) => res.body.data.conversations.map((conversation) => conversation.id).sort()
const HOUR = 60 * 60 * 1000
const MINUTE = 60 * 1000

/** Saves the SLA policy through the workspace settings, as an admin does. */
const saveSla = (sla) =>
  api()
    .put('/v1/workspace/update')
    .set(as(fx.tokens.admin))
    .send({
      name: 'Vartiq',
      language: 'en',
      autoResolve: { enabled: false, value: 7, unit: 'days', message: '', ignoreWaiting: true },
      sla,
    })

describe('snooze', () => {
  const snooze = (token, id, until) => post('/v1/conversations/snooze', token, { conversationId: id, until })

  test('a snoozed conversation leaves the open list, shows under Snoozed and carries its wake-up time', async () => {
    const until = Date.now() + 3 * HOUR
    const res = await snooze(fx.tokens.agentA, fx.ids.ofA, until)
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.status, 'snoozed')
    assert.equal(res.body.data.snoozedUntil, until)

    assert.ok(!idsOf(await list(fx.tokens.agentA, { status: 'open' })).includes(fx.ids.ofA))
    assert.deepEqual(idsOf(await list(fx.tokens.agentA, { status: 'snoozed' })), [fx.ids.ofA])
    assert.ok(idsOf(await list(fx.tokens.agentA, { status: 'all' })).includes(fx.ids.ofA))
  })

  test('the time must be in the future and within 30 days; foreign conversation 404, public user 403', async () => {
    for (const until of [Date.now() - 1000, Date.now() + 31 * 24 * HOUR, 'tomorrow', undefined]) {
      assert.equal((await snooze(fx.tokens.agentA, fx.ids.ofA, until)).status, 400, String(until))
    }
    assert.equal((await snooze(fx.tokens.agentA, fx.ids.ofB, Date.now() + HOUR)).status, 404)
    assert.equal((await snooze(fx.tokens.publicUser, fx.ids.ofA, Date.now() + HOUR)).status, 403)
    assert.equal((await api().post('/v1/conversations/snooze').send({})).status, 401)
  })

  test('the status endpoint cannot snooze, and reopening clears the snooze', async () => {
    assert.equal((await post('/v1/conversations/status', fx.tokens.agentA, { conversationId: fx.ids.ofA, status: 'snoozed' })).status, 400)
    await snooze(fx.tokens.agentA, fx.ids.ofA, Date.now() + HOUR)
    const res = await post('/v1/conversations/status', fx.tokens.agentA, { conversationId: fx.ids.ofA, status: 'open' })
    assert.equal(res.body.data.status, 'open')
    assert.equal(res.body.data.snoozedUntil, null)
  })

  test('the wake-up pass reopens only the conversations that are due', async () => {
    await snooze(fx.tokens.agentA, fx.ids.ofA, Date.now() + HOUR)
    await snooze(fx.tokens.agentB, fx.ids.ofB, Date.now() + HOUR)
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { snoozedUntil: new Date(Date.now() - MINUTE) })
    assert.equal(await wakeSnoozed(), 1)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).status, 'open')
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).snoozedUntil, null)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofB)).status, 'snoozed')
    assert.equal(await wakeSnoozed(), 0)
  })

  test('a customer message wakes a snoozed conversation, and the visitor never sees "snoozed"', async () => {
    await snooze(fx.tokens.agentA, fx.ids.ofA, Date.now() + 5 * HOUR)
    const chat = await api().get('/v1/widget/chat').set(visitor('ofA'))
    assert.equal(chat.body.data.status, 'open')

    const sent = await api().post('/v1/widget/chat/messages').set(visitor('ofA')).send({ text: 'Hello? Anyone there?' })
    assert.equal(sent.status, 201, sent.body.message)
    const saved = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(saved.status, 'open')
    assert.equal(saved.snoozedUntil, null)
  })
})

describe('SLA targets', () => {
  const makeLate = (id, minutesAgo, extra = {}) =>
    // createdAt is immutable in the model, so write it straight to the collection.
    ctx.models.Conversation.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(id) },
      { $set: { createdAt: new Date(Date.now() - minutesAgo * MINUTE), firstReplyAt: null, ...extra } },
    )

  test('with the SLA off nothing is breached and the overview says so', async () => {
    await makeLate(fx.ids.ofA, 500)
    assert.deepEqual(idsOf(await list(fx.tokens.admin, { sla: 'breached' })), [])
    const overview = await api().get('/v1/conversations/overview').set(as(fx.tokens.admin))
    assert.equal(overview.body.data.sla.enabled, false)
    assert.equal(overview.body.data.sla.breached, 0)
  })

  test('the filter and the overview count the open conversations that are late, within each agent\'s access', async () => {
    const saved = await saveSla({ enabled: true, firstResponseMinutes: 15, resolutionMinutes: 60 })
    assert.equal(saved.status, 200, saved.body.message)
    assert.deepEqual(saved.body.data.settings.sla, { enabled: true, firstResponseMinutes: 15, resolutionMinutes: 60 })

    await makeLate(fx.ids.ofA, 30) // no reply for 30 min > 15
    await makeLate(fx.ids.ofB, 5) // fresh
    await makeLate(fx.ids.queue, 90, { firstReplyAt: new Date(Date.now() - 80 * MINUTE) }) // replied in time, unresolved after 60
    await makeLate(fx.ids.ofAdmin, 30, { status: 'resolved' }) // resolved: no longer chased
    await makeLate(fx.ids.named, 30, { status: 'snoozed', snoozedUntil: new Date(Date.now() + HOUR) }) // snoozed: not chased

    assert.deepEqual(idsOf(await list(fx.tokens.admin, { sla: 'breached' })), [fx.ids.ofA, fx.ids.queue].sort())
    // Agent A sees their own late chat and the late one in the shared queue, not Agent B's.
    assert.deepEqual(idsOf(await list(fx.tokens.agentA, { sla: 'breached' })), [fx.ids.ofA, fx.ids.queue].sort())
    assert.deepEqual(idsOf(await list(fx.tokens.agentB, { sla: 'breached' })), [fx.ids.queue])

    const overview = await api().get('/v1/conversations/overview').set(as(fx.tokens.agentB))
    assert.deepEqual(overview.body.data.sla, { enabled: true, firstResponseMinutes: 15, resolutionMinutes: 60, breached: 1 })
  })

  test('a first reply that came after the target stays a breach while the chat is open', async () => {
    await saveSla({ enabled: true, firstResponseMinutes: 15, resolutionMinutes: 600 })
    await makeLate(fx.ids.ofA, 40, { firstReplyAt: new Date(Date.now() - 10 * MINUTE) }) // answered after 30 min
    assert.deepEqual(idsOf(await list(fx.tokens.admin, { sla: 'breached' })), [fx.ids.ofA])
  })

  test('invalid targets are refused, and leaving them out keeps the saved ones', async () => {
    for (const sla of [
      { enabled: true, firstResponseMinutes: 0, resolutionMinutes: 60 },
      { enabled: true, firstResponseMinutes: 15, resolutionMinutes: 99999999 },
      { enabled: true, firstResponseMinutes: 1.5, resolutionMinutes: 60 },
      { enabled: true, firstResponseMinutes: 'soon', resolutionMinutes: 60 },
    ]) {
      assert.equal((await saveSla(sla)).status, 400, JSON.stringify(sla))
    }
    await saveSla({ enabled: true, firstResponseMinutes: 20, resolutionMinutes: 120 })
    const res = await api()
      .put('/v1/workspace/update')
      .set(as(fx.tokens.admin))
      .send({ name: 'Vartiq', language: 'en', autoResolve: { enabled: false, value: 7, unit: 'days', message: '', ignoreWaiting: true } })
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(res.body.data.settings.sla, { enabled: true, firstResponseMinutes: 20, resolutionMinutes: 120 })
  })
})
