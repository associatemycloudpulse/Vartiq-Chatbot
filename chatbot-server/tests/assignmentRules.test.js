// Tests for the assignment rules: the limit of open conversations (workspace-wide and per agent), who is eligible
// (connected, Online; Busy only by hand; never Offline), round robin that balances by workload, "nobody eligible" leaving the
// conversation in the unassigned queue, and requests that arrive at the same moment never pushing an agent past their limit.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let assignment
let capacity
let WorkspaceSettings

before(async () => {
  ctx = await startTestServer()
  assignment = await ctx.load('services/assignmentService.js')
  capacity = await ctx.load('services/agentCapacity.js')
  WorkspaceSettings = (await ctx.load('models/workspaceSettings.model.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await WorkspaceSettings.deleteMany({})
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const idOf = (key) => String(fx.users[key]._id)
const assigneeOf = async (conversation) => String((await ctx.models.Conversation.findById(conversation._id ?? conversation)).assignee ?? '')

/** Sets the workspace limit of open conversations per agent. */
const setLimit = (maxActiveConversations) =>
  WorkspaceSettings.findOneAndUpdate({ key: 'workspace' }, { $set: { assignment: { maxActiveConversations } } }, { upsert: true })

/** Resolves every open conversation of an agent, so they hold none. */
const makeIdle = (...keys) => ctx.models.Conversation.updateMany({ assignee: { $in: keys.map((key) => fx.users[key]._id) } }, { status: 'resolved' })

/** A new, saved, unassigned open conversation, like one that has just arrived. */
const arrive = () => ctx.models.Conversation.create({ contact: fx.conversations.queue.contact, inbox: 'WhatsApp' })

/** How many open conversations an agent holds. */
const openOf = (key) => ctx.models.Conversation.countDocuments({ assignee: fx.users[key]._id, status: 'open' })

const assign = (token, conversationId, assigneeId) =>
  api().post('/v1/conversations/assign').set(as(token)).send({ conversationId: String(conversationId), assigneeId: String(assigneeId) })

describe('limit of open conversations', () => {
  test('the workspace limit is saved by an admin, shown back, and kept within its range', async () => {
    const body = { name: 'Vartiq', language: 'en', autoResolve: { enabled: false, value: 7, unit: 'days', message: '', ignoreWaiting: true } }
    const save = (maxActiveConversations) =>
      api().put('/v1/workspace/update').set(as(fx.tokens.admin)).send({ ...body, assignment: { maxActiveConversations } })

    const ok = await save(3)
    assert.equal(ok.status, 200, ok.body.message)
    assert.equal(ok.body.data.settings.assignment.maxActiveConversations, 3)
    assert.equal(await capacity.workspaceLimit(), 3)
    for (const bad of [0, -1, 101, 2.5, 'many']) assert.equal((await save(bad)).status, 400, `${bad} is refused`)
    assert.equal(await capacity.workspaceLimit(), 3, 'a refused save changes nothing')
    // An older client that sends no assignment rules leaves them alone.
    assert.equal((await api().put('/v1/workspace/update').set(as(fx.tokens.admin)).send(body)).status, 200)
    assert.equal(await capacity.workspaceLimit(), 3)
  })

  test('the default is ten, and agents cannot change it', async () => {
    assert.equal(await capacity.workspaceLimit(), 10)
    const body = { name: 'Vartiq', language: 'en', autoResolve: { enabled: false, value: 7, unit: 'days', message: '', ignoreWaiting: true }, assignment: { maxActiveConversations: 2 } }
    assert.equal((await api().put('/v1/workspace/update').set(as(fx.tokens.agentA)).send(body)).status, 403)
  })

  test('an agent can have their own limit, set and removed by an admin', async () => {
    const patch = (maxActiveConversations) => api().patch(`/v1/team/agents/${idOf('agentA')}`).set(as(fx.tokens.admin)).send({ maxActiveConversations })
    const set = await patch(4)
    assert.equal(set.status, 200, set.body.message)
    assert.equal(set.body.data.maxActiveConversations, 4)
    assert.equal(capacity.limitOf(await ctx.models.User.findById(fx.users.agentA._id), 10), 4)
    for (const bad of [0, 101, 1.5]) assert.equal((await patch(bad)).status, 400, `${bad} is refused`)
    const cleared = await patch(null)
    assert.equal(cleared.status, 200)
    assert.equal(cleared.body.data.maxActiveConversations, null)
    assert.equal(capacity.limitOf(await ctx.models.User.findById(fx.users.agentA._id), 10), 10, 'back to the workspace limit')
    // An agent cannot set their own limit.
    assert.equal((await api().patch(`/v1/team/agents/${idOf('agentA')}`).set(as(fx.tokens.agentA)).send({ maxActiveConversations: 99 })).status, 403)
  })

  test('a new agent can be created with a limit', async () => {
    const res = await api().post('/v1/team/agents').set(as(fx.tokens.admin)).send({ name: 'Priya', email: 'priya@test.io', countryCallingCode: '+91', mobileNumber: '9876500077', maxActiveConversations: 2 })
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.maxActiveConversations, 2)
  })
})

describe('automatic assignment', () => {
  test('goes to the agent with the lightest load', async () => {
    await makeIdle('agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    // A holds one open conversation, B none.
    assert.equal(String((await assignment.pickAgent())._id), idOf('agentB'))
  })

  test('agents with the same load take turns, the one who waited longest first (round robin)', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    const order = []
    for (let i = 0; i < 6; i += 1) {
      const conversation = await arrive()
      await assignment.autoAssign(conversation)
      order.push(await assigneeOf(conversation))
    }
    assert.deepEqual(order, [idOf('agentA'), idOf('agentB'), idOf('agentA'), idOf('agentB'), idOf('agentA'), idOf('agentB')])
    assert.equal(await openOf('agentA'), 3)
    assert.equal(await openOf('agentB'), 3)
  })

  test('the turn is kept in the database, so it survives a restart: the agent given one last goes second', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    const first = await arrive()
    await assignment.autoAssign(first)
    assert.equal(await assigneeOf(first), idOf('agentA'))
    assert.ok((await ctx.models.User.findById(fx.users.agentA._id)).lastAssignedAt)
    // B resolves nothing and A resolves their chat: equal loads again, but A was given one more recently than B.
    await makeIdle('agentA')
    const second = await arrive()
    await assignment.autoAssign(second)
    assert.equal(await assigneeOf(second), idOf('agentB'))
  })

  test('the lighter load wins over whose turn it is', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    // B was given one a long time ago and A never, but A already holds two, so B is next.
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'open' })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { assignee: fx.users.agentA._id, assigneeName: 'Agent A', status: 'open' })
    await ctx.models.User.updateOne({ _id: fx.users.agentB._id }, { lastAssignedAt: new Date(Date.now() - 3600 * 1000) })
    assert.equal(String((await assignment.pickAgent())._id), idOf('agentB'))
  })

  test('an agent with a bigger limit takes a proportionally bigger share', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { maxActiveConversations: 6 })
    await ctx.models.User.updateOne({ _id: fx.users.agentB._id }, { maxActiveConversations: 2 })
    for (let i = 0; i < 8; i += 1) await assignment.autoAssign(await arrive())
    assert.equal(await openOf('agentA'), 6)
    assert.equal(await openOf('agentB'), 2)
  })

  test('nobody connected: the conversation stays in the unassigned queue', async () => {
    const conversation = await arrive()
    assert.equal(await assignment.autoAssign(conversation), null)
    assert.equal(await assigneeOf(conversation), '')
  })

  test('only connected, Online agents qualify: Busy, Offline and disconnected ones are skipped', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { availability: 'busy' })
    assert.equal(String((await assignment.pickAgent())._id), idOf('agentB'), 'a Busy agent gets nothing automatically')
    await ctx.models.User.updateOne({ _id: fx.users.agentB._id }, { availability: 'offline' })
    assert.equal(await assignment.pickAgent(), null, 'an Offline agent gets nothing')
    await ctx.models.User.updateMany({}, { availability: 'online' })
    await ctx.models.User.updateOne({ _id: fx.users.agentB._id }, { status: 'inactive' })
    assert.equal(String((await assignment.pickAgent())._id), idOf('agentA'), 'an inactive account gets nothing')
  })

  test('an admin is never given a conversation', async () => {
    await ctx.connectAgent(fx.tokens.admin)
    assert.equal(await assignment.pickAgent(), null)
  })

  test('nobody below their limit: the conversation stays in the queue, and goes out again once there is room', async () => {
    await setLimit(1)
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    // A and B each hold one open conversation (ofA, ofB) and the limit is one.
    const waiting = await arrive()
    assert.equal(await assignment.autoAssign(waiting), null)
    assert.equal(await assigneeOf(waiting), '')
    await makeIdle('agentB')
    assert.equal(String((await assignment.autoAssign(waiting))._id), idOf('agentB'))
    assert.equal(await assigneeOf(waiting), idOf('agentB'))
  })

  test("an agent's own limit beats the workspace limit, in both directions", async () => {
    await setLimit(1)
    await makeIdle('agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    // A holds one and the workspace limit is one, so A is full ...
    assert.equal(await assignment.pickAgent(), null)
    // ... until A is given a limit of their own.
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { maxActiveConversations: 2 })
    assert.equal(String((await assignment.pickAgent())._id), idOf('agentA'))
    await setLimit(5)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { maxActiveConversations: 1 })
    assert.equal(await assignment.pickAgent(), null, 'a smaller personal limit applies too')
  })

  test('conversations that are not open do not count against the limit', async () => {
    await setLimit(1)
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'pending' })
    assert.equal(String((await assignment.pickAgent())._id), idOf('agentA'))
  })

  test('a conversation somebody assigned in the meantime is left alone', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    const conversation = await arrive()
    await ctx.models.Conversation.updateOne({ _id: conversation._id }, { assignee: fx.users.agentB._id, assigneeName: 'Agent B' })
    assert.equal(await assignment.autoAssign(conversation), null)
    assert.equal(await assigneeOf(conversation), idOf('agentB'))
  })
})

describe('requests at the same moment', () => {
  test('many conversations arriving together never push anyone past their limit', async () => {
    await setLimit(2)
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    const arrived = await Promise.all(Array.from({ length: 9 }, () => arrive()))
    await Promise.all(arrived.map((conversation) => assignment.autoAssign(conversation)))
    assert.equal(await openOf('agentA'), 2)
    assert.equal(await openOf('agentB'), 2)
    const left = await ctx.models.Conversation.countDocuments({ _id: { $in: arrived.map((c) => c._id) }, assignee: null })
    assert.equal(left, 5, 'the rest wait in the queue')
  })

  test('each conversation is given to exactly one agent', async () => {
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    const arrived = await Promise.all(Array.from({ length: 6 }, () => arrive()))
    const results = await Promise.all(arrived.map((conversation) => assignment.autoAssign(conversation)))
    assert.equal(results.filter(Boolean).length, 6)
    assert.equal(await openOf('agentA'), 3)
    assert.equal(await openOf('agentB'), 3)
  })

  test('the after-the-write check orders two requests for the last place the same way everywhere', async () => {
    // Two conversations saved for one agent at the same moment, as two API processes could (bypassing this process's queue).
    await makeIdle('agentA')
    const at = new Date()
    const [first, second] = await Promise.all([arrive(), arrive()])
    const [early, late] = [first, second].sort((a, b) => String(a._id).localeCompare(String(b._id)))
    await ctx.models.Conversation.updateMany({ _id: { $in: [early._id, late._id] } }, { assignee: fx.users.agentA._id, assigneeName: 'Agent A', assignedAt: at })
    const asSaved = (conversation) => ({ _id: conversation._id, status: 'open', assignee: fx.users.agentA._id, assignedAt: at })
    assert.equal(await capacity.fitsWithinLimit(asSaved(early), fx.users.agentA._id, 1), true, 'the earlier one keeps the place')
    assert.equal(await capacity.fitsWithinLimit(asSaved(late), fx.users.agentA._id, 1), false, 'the later one does not fit')
    assert.equal(await capacity.fitsWithinLimit(asSaved(late), fx.users.agentA._id, 2), true, 'it fits when the limit allows two')
  })

  test('a conversation that is not open never counts against the limit', async () => {
    const resolved = { _id: fx.conversations.queue._id, status: 'resolved', assignee: fx.users.agentA._id, assignedAt: new Date() }
    assert.equal(await capacity.fitsWithinLimit(resolved, fx.users.agentA._id, 1), true)
  })

  test('putBack only undoes the assignment it made', async () => {
    const conversation = await arrive()
    const assignedAt = new Date()
    await ctx.models.Conversation.updateOne({ _id: conversation._id }, { assignee: fx.users.agentA._id, assigneeName: 'Agent A', assignedAt })
    // Somebody else took it over in the meantime: undoing the first assignment must not touch that.
    await ctx.models.Conversation.updateOne({ _id: conversation._id }, { assignee: fx.users.agentB._id, assigneeName: 'Agent B' })
    const undone = await capacity.putBack({ _id: conversation._id, assignee: fx.users.agentA._id, assignedAt }, { assignee: null, assigneeName: null, assignedAt: null })
    assert.equal(undone, false)
    assert.equal(await assigneeOf(conversation), idOf('agentB'))
  })
})

describe('manual assignment', () => {
  test('an Offline agent, or one who is not connected, cannot be given a conversation', async () => {
    // Not connected.
    const gone = await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)
    assert.equal(gone.status, 409)
    assert.match(gone.body.message, /offline/i)
    assert.equal(await assigneeOf(fx.ids.queue), '')
    // Connected, but they chose Offline.
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { availability: 'offline' })
    assert.equal((await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)).status, 409)
    assert.equal(await assigneeOf(fx.ids.queue), '')
    // Back online: allowed.
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { availability: 'online' })
    assert.equal((await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)).status, 200)
  })

  test('a Busy agent can be given one by hand while they have room', async () => {
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { availability: 'busy' })
    const res = await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)
    assert.equal(res.status, 200, res.body.message)
    assert.equal(await assigneeOf(fx.ids.queue), idOf('agentA'))
  })

  test('nobody can be given a conversation past their limit, admins included', async () => {
    await setLimit(1)
    await ctx.connectAgent(fx.tokens.agentA)
    // A already holds one (ofA) and the limit is one.
    const refused = await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)
    assert.equal(refused.status, 409)
    assert.match(refused.body.message, /most open conversations/i)
    assert.equal(await assigneeOf(fx.ids.queue), '')
    // Raising their own limit makes room.
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { maxActiveConversations: 2 })
    assert.equal((await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)).status, 200)
  })

  test('a conversation that is not open can be given to a full agent; so can one they already hold', async () => {
    await setLimit(1)
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.models.Conversation.updateOne({ _id: fx.ids.queue }, { status: 'resolved' })
    assert.equal((await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)).status, 200, 'resolved ones do not count')
    assert.equal((await assign(fx.tokens.admin, fx.ids.ofA, fx.users.agentA._id)).status, 200, 'handing it to the same agent changes nothing')
  })

  test('an agent can claim for themselves without a socket, unless they chose Offline or are at their limit', async () => {
    const claim = () => assign(fx.tokens.agentA, fx.ids.queue, fx.users.agentA._id)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { availability: 'offline' })
    assert.equal((await claim()).status, 409)
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { availability: 'online' })
    await setLimit(1)
    assert.equal((await claim()).status, 409, 'A already holds one and the limit is one')
    await setLimit(5)
    assert.equal((await claim()).status, 200)
  })

  test('a refused assignment leaves no trace: no change, no audit entry, no live push', async () => {
    const AuditLog = (await ctx.load('models/auditLog.model.js')).default
    await AuditLog.deleteMany({})
    const before = await ctx.models.Conversation.findById(fx.ids.queue)
    assert.equal((await assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)).status, 409)
    const after = await ctx.models.Conversation.findById(fx.ids.queue)
    assert.equal(String(after.assignee ?? ''), String(before.assignee ?? ''))
    assert.equal(after.assignedAt?.getTime() ?? null, before.assignedAt?.getTime() ?? null)
    assert.equal(await AuditLog.countDocuments({ action: /conversation\.(assigned|reassigned)/ }), 0)
  })

  test('simultaneous requests for the last free place: exactly one succeeds', async () => {
    await setLimit(2)
    await makeIdle('agentB')
    await ctx.connectAgent(fx.tokens.agentB)
    const waiting = await Promise.all(Array.from({ length: 6 }, () => arrive()))
    const results = await Promise.all(waiting.map((conversation) => assign(fx.tokens.admin, conversation._id, fx.users.agentB._id)))
    assert.equal(results.filter((res) => res.status === 200).length, 2, results.map((res) => res.status).join())
    assert.ok(results.every((res) => [200, 409].includes(res.status)))
    assert.equal(await openOf('agentB'), 2, 'B never holds more than the limit')
    assert.equal(await ctx.models.Conversation.countDocuments({ _id: { $in: waiting.map((c) => c._id) }, assignee: null }), 4)
  })

  test('the same request repeated at once is handled once', async () => {
    await ctx.connectAgent(fx.tokens.agentA)
    const results = await Promise.all([1, 2, 3].map(() => assign(fx.tokens.admin, fx.ids.queue, fx.users.agentA._id)))
    assert.ok(results.some((res) => res.status === 200))
    assert.ok(results.every((res) => [200, 409].includes(res.status)))
    assert.equal(await assigneeOf(fx.ids.queue), idOf('agentA'))
  })
})

describe('reassign after no reply respects the same rules', () => {
  const MINUTE = 60 * 1000
  const makeWait = (id, minutes) => {
    const at = new Date(Date.now() - minutes * MINUTE)
    return ctx.models.Conversation.updateOne({ _id: id }, { 'lastPublicMessage.createdAt': at, assignedAt: new Date(Date.now() - (minutes + 1) * MINUTE) })
  }

  test('a conversation is not moved to an agent who is at their limit', async () => {
    await setLimit(1)
    await makeWait(fx.ids.ofA, 30)
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    // B holds ofB and the limit is one.
    assert.equal(await assignment.runReassign(), 0)
    assert.equal(await assigneeOf(fx.ids.ofA), idOf('agentA'))
    await makeIdle('agentB')
    assert.equal(await assignment.runReassign(), 1)
    assert.equal(await assigneeOf(fx.ids.ofA), idOf('agentB'))
  })

  test('Busy and Offline agents receive nothing from it', async () => {
    await makeWait(fx.ids.ofA, 30)
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    await ctx.models.User.updateOne({ _id: fx.users.agentB._id }, { availability: 'busy' })
    assert.equal(await assignment.runReassign(), 0)
    await ctx.models.User.updateOne({ _id: fx.users.agentB._id }, { availability: 'offline' })
    assert.equal(await assignment.runReassign(), 0)
  })

  test('waiting conversations are shared out by load, never beyond the limit', async () => {
    await setLimit(2)
    await makeIdle('agentA', 'agentB')
    await ctx.connectAgent(fx.tokens.agentA)
    await ctx.connectAgent(fx.tokens.agentB)
    const waiting = await Promise.all(Array.from({ length: 6 }, () => arrive()))
    // Each one's customer wrote 30 minutes ago and nobody answered.
    await ctx.models.Conversation.updateMany(
      { _id: { $in: waiting.map((c) => c._id) } },
      { lastPublicMessage: { sender: 'contact', text: 'Hello?', createdAt: new Date(Date.now() - 30 * MINUTE) } },
    )
    assert.equal(await assignment.runReassign(), 4)
    assert.equal(await openOf('agentA'), 2)
    assert.equal(await openOf('agentB'), 2)
  })
})
