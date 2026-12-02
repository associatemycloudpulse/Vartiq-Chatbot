// Tests for automatic assignment: only online teammates (a live inbox socket) get a new conversation, and an open
// conversation whose customer waited too long without a public reply moves to another online teammate.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { io as connect } from 'socket.io-client'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let assignment
const open = []

before(async () => {
  ctx = await startTestServer()
  assignment = await ctx.load('services/assignmentService.js')
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})
afterEach(() => {
  while (open.length) open.pop().disconnect()
})

/** Connects an agent's inbox socket (that agent is then online). */
const goOnline = (key) =>
  new Promise((resolve, reject) => {
    const socket = connect(ctx.baseUrl, { auth: { token: fx.tokens[key] }, transports: ['websocket'], reconnection: false, forceNew: true })
    open.push(socket)
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })

const MINUTE = 60 * 1000
/** Makes the customer's last message `minutes` old and the assignment older than that. */
const makeWait = (id, minutes) => {
  const at = new Date(Date.now() - minutes * MINUTE)
  return ctx.models.Conversation.updateOne({ _id: id }, { 'lastPublicMessage.createdAt': at, assignedAt: new Date(Date.now() - (minutes + 1) * MINUTE) })
}
const assigneeOf = async (id) => String((await ctx.models.Conversation.findById(id)).assignee ?? '')

describe('pickAgent', () => {
  test('nobody online: no one is picked, even though active teammates exist', async () => {
    assert.equal(await assignment.pickAgent(), null)
  })

  test('only online teammates are considered, least busy first', async () => {
    await goOnline('agentB')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentB._id))
    // Agent A is free of open chats once theirs is resolved; both online, A has the earlier account.
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'resolved' })
    await goOnline('agentA')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentA._id))
  })

  test('an online admin is never picked: admins do not answer customers', async () => {
    await goOnline('admin')
    assert.equal(await assignment.pickAgent(), null)
    await goOnline('agentB')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentB._id))
  })

  test('an offline agent with no chats is skipped for a busier online one', async () => {
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'resolved' })
    await goOnline('agentB')
    assert.equal(String((await assignment.pickAgent())._id), String(fx.users.agentB._id))
  })
})

describe('reassign after no reply', () => {
  test('a conversation waiting past the limit moves to another online teammate', async () => {
    await makeWait(fx.ids.ofA, 30)
    await goOnline('agentA')
    await goOnline('agentB')
    assert.equal(await assignment.runReassign(), 1)
    assert.equal(await assigneeOf(fx.ids.ofA), String(fx.users.agentB._id))
    const saved = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(saved.assigneeName, 'Agent B')
    assert.ok(saved.assignedAt > new Date(Date.now() - MINUTE))
  })

  test('a fresh hand-over gets a new waiting period: the next pass leaves it alone', async () => {
    await makeWait(fx.ids.ofA, 30)
    await goOnline('agentA')
    await goOnline('agentB')
    await assignment.runReassign()
    assert.equal(await assignment.runReassign(), 0)
  })

  test('nothing moves while the customer has waited less than the limit', async () => {
    await makeWait(fx.ids.ofA, 2)
    await goOnline('agentA')
    await goOnline('agentB')
    assert.equal(await assignment.runReassign(), 0)
    assert.equal(await assigneeOf(fx.ids.ofA), String(fx.users.agentA._id))
  })

  test('a conversation the team answered last is not moved', async () => {
    await makeWait(fx.ids.ofA, 30)
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { 'lastPublicMessage.sender': 'agent' })
    await goOnline('agentA')
    await goOnline('agentB')
    assert.equal(await assignment.runReassign(), 0)
  })

  test('nobody else online: the conversation stays where it is', async () => {
    await makeWait(fx.ids.ofA, 30)
    await goOnline('agentA')
    assert.equal(await assignment.runReassign(), 0)
    assert.equal(await assigneeOf(fx.ids.ofA), String(fx.users.agentA._id))
  })

  test('nobody online at all: nothing happens', async () => {
    await makeWait(fx.ids.ofA, 30)
    assert.equal(await assignment.runReassign(), 0)
  })

  test('a waiting queued conversation goes to an online teammate; one named for an account-less teammate does not', async () => {
    await makeWait(fx.ids.queue, 30)
    await makeWait(fx.ids.named, 30)
    await goOnline('agentB')
    await ctx.models.Conversation.updateMany({ _id: { $in: [fx.ids.ofA, fx.ids.ofB, fx.ids.ofAdmin] } }, { status: 'resolved' })
    assert.equal(await assignment.runReassign(), 1)
    assert.equal(await assigneeOf(fx.ids.queue), String(fx.users.agentB._id))
    assert.equal(await assigneeOf(fx.ids.named), '')
  })

  test('the new assignee sees it live and the old one loses it', async () => {
    await makeWait(fx.ids.ofA, 30)
    const a = await goOnline('agentA')
    const b = await goOnline('agentB')
    const events = { a: [], b: [] }
    a.onAny((event) => events.a.push(event))
    b.onAny((event) => events.b.push(event))
    await assignment.runReassign()
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.ok(events.b.includes('conversation:upsert'))
    assert.ok(events.a.includes('conversation:remove'))
  })
})
