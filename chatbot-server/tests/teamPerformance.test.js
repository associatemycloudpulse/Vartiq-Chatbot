// Tests for the dashboard's per-teammate numbers (`performance` in GET /v1/conversations/overview): conversations resolved
// today, average first reply and average rating over the last 7 days. Run with `npm test`.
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
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const DAY = 24 * 60 * 60 * 1000

/** Writes dates straight to the collection, so createdAt can be set to a past moment. */
const setConversation = async (id, fields) => {
  const { _id } = await ctx.models.Conversation.findById(id)
  return ctx.models.Conversation.collection.updateOne({ _id }, { $set: fields })
}
const rowOf = async (token, key) => {
  const res = await api().get('/v1/conversations/overview').set(as(token))
  assert.equal(res.status, 200)
  return { all: res.body.data.performance, row: res.body.data.performance.find((entry) => entry.assigneeId === String(fx.users[key]._id)) }
}

describe('team performance in the overview', () => {
  test('counts what the agent resolved today, with the average first reply and rating', async () => {
    const created = new Date(Date.now() - 2 * 60 * 60 * 1000)
    await setConversation(fx.ids.ofA, {
      status: 'resolved',
      createdAt: created,
      firstReplyAt: new Date(created.getTime() + 30 * 1000),
      resolvedAt: new Date(),
      rating: { score: 5, comment: '', ratedAt: new Date() },
    })
    const { row } = await rowOf(fx.tokens.admin, 'agentA')
    assert.equal(row.closedToday, 1)
    assert.equal(row.avgReplySeconds, 30)
    assert.equal(row.csat, 5)
  })

  test('resolved yesterday is not "closed today", and replies or ratings older than 7 days are not averaged', async () => {
    const old = new Date(Date.now() - 10 * DAY)
    await setConversation(fx.ids.ofA, {
      status: 'resolved',
      createdAt: old,
      firstReplyAt: new Date(old.getTime() + 60 * 1000),
      resolvedAt: new Date(Date.now() - DAY),
      rating: { score: 1, comment: '', ratedAt: old },
    })
    const { row } = await rowOf(fx.tokens.admin, 'agentA')
    assert.equal(row?.closedToday ?? 0, 0)
    assert.equal(row?.avgReplySeconds ?? null, null)
    assert.equal(row?.csat ?? null, null)
  })

  test('an agent only gets numbers for conversations they can see', async () => {
    const created = new Date(Date.now() - 60 * 60 * 1000)
    await setConversation(fx.ids.ofA, { status: 'resolved', createdAt: created, firstReplyAt: new Date(created.getTime() + 10 * 1000), resolvedAt: new Date() })
    const { all } = await rowOf(fx.tokens.agentB, 'agentA')
    assert.ok(!all.some((entry) => entry.assigneeId === String(fx.users.agentA._id)))
  })
})

describe('resolved counts in the overview', () => {
  const overviewFor = async (token) => {
    const res = await api().get('/v1/conversations/overview').set(as(token))
    assert.equal(res.status, 200)
    return res.body.data
  }

  test('start at zero when nothing is resolved', async () => {
    const overview = await overviewFor(fx.tokens.admin)
    assert.equal(overview.resolved, 0)
    assert.equal(overview.resolvedToday, 0)
  })

  test('count every resolved conversation, and separately the ones resolved today', async () => {
    await setConversation(fx.ids.ofA, { status: 'resolved', resolvedAt: new Date() })
    await setConversation(fx.ids.ofB, { status: 'resolved', resolvedAt: new Date(Date.now() - 2 * DAY) })
    const overview = await overviewFor(fx.tokens.admin)
    assert.equal(overview.resolved, 2)
    assert.equal(overview.resolvedToday, 1)
    // Every one of the five fixture conversations is counted exactly once: resolved ones are not also open or pending.
    assert.equal(overview.open + overview.pending + overview.resolved, 5)
  })

  test('a resolved conversation with no resolution time still counts in total, but not as today', async () => {
    await setConversation(fx.ids.ofA, { status: 'resolved', resolvedAt: null })
    const overview = await overviewFor(fx.tokens.admin)
    assert.equal(overview.resolved, 1)
    assert.equal(overview.resolvedToday, 0)
  })

  test('resolving and reopening through the API moves the numbers at once', async () => {
    const setStatus = (status) => api().post('/v1/conversations/status').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, status })
    assert.equal((await setStatus('resolved')).status, 200)
    let overview = await overviewFor(fx.tokens.admin)
    assert.equal(overview.resolved, 1)
    assert.equal(overview.resolvedToday, 1)
    assert.equal((await setStatus('open')).status, 200)
    overview = await overviewFor(fx.tokens.admin)
    assert.equal(overview.resolved, 0)
    assert.equal(overview.resolvedToday, 0)
  })

  test("an agent's numbers cover only the conversations they can see", async () => {
    await setConversation(fx.ids.ofA, { status: 'resolved', resolvedAt: new Date() })
    await setConversation(fx.ids.ofB, { status: 'resolved', resolvedAt: new Date() })
    const asAgentB = await overviewFor(fx.tokens.agentB)
    assert.equal(asAgentB.resolved, 1, "only agent B's own conversation")
    assert.equal(asAgentB.resolvedToday, 1)
    assert.equal((await overviewFor(fx.tokens.admin)).resolved, 2)
  })
})
