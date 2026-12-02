// Tests for messages living in their own collection: the inbox list is filtered, searched and paged on the server
// and carries only a message summary, a thread is read a page at a time, the dashboard numbers cover every
// conversation, a long thread never grows the conversation document, and old embedded messages can be migrated.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import crypto from 'node:crypto'
import mongoose from 'mongoose'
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
const list = (query, token = fx.tokens.admin) => api().get('/v1/conversations/list').query(query).set(as(token))
const thread = (query, token = fx.tokens.admin) => api().get('/v1/conversations/messages').query(query).set(as(token))
const ids = (res) => res.body.data.conversations.map((conversation) => conversation.id)

/** Adds `count` more messages ("m1".."mN") after the fixture's first message, oldest first, one second apart. */
const addMany = async (id, count) => {
  const base = Date.now()
  for (let n = 1; n <= count; n += 1) {
    await ctx.seedMessage(id, { sender: n % 2 ? 'contact' : 'agent', text: `m${n}`, createdAt: new Date(base + n * 1000) })
  }
}

describe('saving messages', () => {
  test('a message goes to the messages collection and the conversation only keeps a summary', async () => {
    const res = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'Hi there' })
    assert.equal(res.status, 201, res.body.message)

    const raw = await mongoose.connection.collection('conversations').findOne({ _id: fx.conversations.ofA._id })
    assert.equal(raw.messages, undefined, 'no embedded messages array')
    assert.equal(raw.messageCount, 2)
    assert.equal(raw.firstMessage.text, 'Hello from Contact ca')
    assert.equal(raw.lastMessage.text, 'Hi there')
    assert.equal(raw.lastPublicMessage.text, 'Hi there')
    assert.equal(await mongoose.connection.collection('messages').countDocuments({ conversation: raw._id }), 2)
  })

  test('a private note updates lastMessage but not lastPublicMessage', async () => {
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'secret', isPrivate: true })
    const saved = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(saved.lastMessage.text, 'secret')
    assert.equal(saved.lastMessage.isPrivate, true)
    assert.equal(saved.lastPublicMessage.text, 'Hello from Contact ca')
    assert.equal(saved.messageCount, 2)
  })

  test('the conversation document does not grow with the thread', async () => {
    const size = async () => (await mongoose.connection.collection('conversations').aggregate([{ $match: { _id: fx.conversations.ofA._id } }, { $project: { bytes: { $bsonSize: '$$ROOT' } } }]).toArray())[0].bytes
    const small = await size()
    await addMany(fx.ids.ofA, 120)
    assert.ok(Math.abs((await size()) - small) < 100, 'only the short summary changed, the size does not follow the thread')
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).messageCount, 121)
  })

  test('a long message is cut in the summary but kept whole in the thread', async () => {
    const text = 'x'.repeat(1000)
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text })
    const saved = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(saved.lastMessage.text.length, ctx.constant.inboxPaging.summaryLength)
    assert.equal((await ctx.messagesOf(fx.ids.ofA)).at(-1).text.length, 1000)
  })

  test('the same external message id cannot be saved twice in one conversation', async () => {
    await ctx.seedMessage(fx.ids.ofA, { sender: 'contact', text: 'a', externalId: 'mid.1' })
    await assert.rejects(ctx.seedMessage(fx.ids.ofA, { sender: 'contact', text: 'a again', externalId: 'mid.1' }), { code: 11000 })
    await ctx.seedMessage(fx.ids.ofB, { sender: 'contact', text: 'other chat', externalId: 'mid.1' })
  })
})

describe('GET /conversations/list (server side)', () => {
  test('carries a summary and no messages', async () => {
    const res = await list({}, fx.tokens.agentA)
    assert.equal(res.status, 200, res.body.message)
    for (const conversation of res.body.data.conversations) {
      assert.equal(conversation.messages, undefined)
      assert.equal(conversation.messageCount, 1)
      assert.equal(typeof conversation.firstMessage.createdAt, 'number')
      assert.equal(conversation.lastPublicMessage.sender, 'contact')
    }
  })

  test('pages with a `before` cursor, newest activity first', async () => {
    const now = Date.now()
    const order = ['ofA', 'ofB', 'queue', 'named', 'ofAdmin']
    await Promise.all(order.map((key, index) => ctx.models.Conversation.updateOne({ _id: fx.ids[key] }, { lastMessageAt: new Date(now - index * 60000) })))
    const first = await list({ limit: 2 })
    assert.deepEqual(ids(first), [fx.ids.ofA, fx.ids.ofB])
    assert.equal(first.body.data.hasMore, true)
    const second = await list({ limit: 2, before: first.body.data.nextCursor })
    assert.deepEqual(ids(second), [fx.ids.queue, fx.ids.named])
    const last = await list({ limit: 2, before: second.body.data.nextCursor })
    assert.deepEqual(ids(last), [fx.ids.ofAdmin])
    assert.equal(last.body.data.hasMore, false)
    assert.equal(last.body.data.nextCursor, null)
  })

  test('a conversation that moves while the client is paging does not make the next page skip or repeat rows', async () => {
    const now = Date.now()
    const order = ['ofA', 'ofB', 'queue', 'named', 'ofAdmin']
    await Promise.all(order.map((key, index) => ctx.models.Conversation.updateOne({ _id: fx.ids[key] }, { lastMessageAt: new Date(now - index * 60000) })))
    const first = await list({ limit: 2 })
    // The last row of page one gets a new message and jumps to the top: a cursor made from row values (not a row count) still continues after where it was.
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { lastMessageAt: new Date(now + 60000) })
    const second = await list({ limit: 2, before: first.body.data.nextCursor })
    assert.deepEqual(ids(second), [fx.ids.queue, fx.ids.named], 'nothing skipped')
    assert.equal(ids(second).includes(fx.ids.ofB), false)
  })

  test('the tab counts come with the first page only, from one query and no countDocuments', async () => {
    const { Conversation } = ctx.models
    const counted = { countDocuments: 0, aggregate: 0 }
    const original = { countDocuments: Conversation.countDocuments, aggregate: Conversation.aggregate }
    for (const name of Object.keys(counted)) {
      Conversation[name] = function counting(...args) {
        counted[name] += 1
        return original[name].apply(this, args)
      }
    }
    try {
      const first = await list({ limit: 2 })
      assert.deepEqual(first.body.data.counts, { mine: 1, unassigned: 1, all: 5 })
      assert.equal(counted.countDocuments, 0)
      assert.equal(counted.aggregate, 1, 'one aggregation for all three tabs')
      counted.aggregate = 0
      const second = await list({ limit: 2, before: first.body.data.nextCursor })
      assert.equal(second.body.data.counts, undefined)
      assert.equal(counted.aggregate, 0, 'a later page runs no count at all')
    } finally {
      Object.assign(Conversation, original)
    }
  })

  test('limit is capped and bad values are rejected', async () => {
    assert.equal((await list({ limit: 0 })).status, 400)
    assert.equal((await list({ limit: ctx.constant.inboxPaging.maxPageSize + 1 })).status, 400)
    assert.equal((await list({ before: 'not-a-cursor' })).status, 400)
    assert.equal((await list({ before: Buffer.from(JSON.stringify([1, { $ne: 1 }])).toString('base64url') })).status, 400)
    assert.equal((await list({ sort: 'urgency', before: Buffer.from(JSON.stringify([1, 'a'.repeat(24)])).toString('base64url') })).status, 400, 'a cursor of the wrong sort')
    assert.equal((await list({ status: 'weird' })).status, 400)
    assert.equal((await list({ tab: 'weird' })).status, 400)
  })

  test('filters by status, tag and urgency', async () => {
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { status: 'resolved', labels: ['billing'], priority: 'high' })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { labels: ['billing'] })
    assert.deepEqual(ids(await list({ status: 'resolved' })), [fx.ids.ofA])
    assert.equal(ids(await list({ status: 'open' })).includes(fx.ids.ofA), false)
    assert.equal(ids(await list({ status: 'all' })).length, 5)
    assert.deepEqual(ids(await list({ tag: 'billing', status: 'all' })).sort(), [fx.ids.ofA, fx.ids.ofB].sort())
    assert.deepEqual(ids(await list({ priority: 'high', status: 'all' })), [fx.ids.ofA])
  })

  test('assignee tabs, with a count for every tab', async () => {
    const mine = await list({ tab: 'mine' }, fx.tokens.agentA)
    assert.deepEqual(ids(mine), [fx.ids.ofA])
    const queue = await list({ tab: 'unassigned' }, fx.tokens.agentA)
    assert.deepEqual(ids(queue), [fx.ids.queue])
    assert.deepEqual(queue.body.data.counts, { mine: 1, unassigned: 1, all: 2 })
  })

  test('message search uses the text index: whole words, notes included', async () => {
    const indexes = await ctx.models.Message.collection.indexes()
    assert.ok(indexes.some((index) => index.weights?.text), 'a text index exists on messages')
    await ctx.seedMessage(fx.ids.ofB, { sender: 'contact', text: 'My invoice never arrived' })
    assert.deepEqual(ids(await list({ q: 'Invoice' })), [fx.ids.ofB])
    assert.deepEqual(ids(await list({ q: 'invoi' })), [], 'part of a word is not found in message text')
  })

  test('searches message text (notes included), contact name and tags', async () => {
    await ctx.seedMessage(fx.ids.ofB, { sender: 'agent', text: 'Refund ticket #4521 (urgent)', isPrivate: true })
    assert.deepEqual(ids(await list({ q: 'ticket #4521' })), [fx.ids.ofB])
    assert.deepEqual(ids(await list({ q: 'REFUND' })), [fx.ids.ofB])
    assert.deepEqual(ids(await list({ q: 'Contact cq' })), [fx.ids.queue])
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { labels: ['vip-client'] })
    assert.deepEqual(ids(await list({ q: 'vip-cl' })), [fx.ids.ofA])
    assert.deepEqual(ids(await list({ q: 'zzz-nothing' })), [])
  })

  test('search treats the text literally and stays inside the agent\'s own conversations', async () => {
    await ctx.seedMessage(fx.ids.ofB, { sender: 'contact', text: 'price is $5 (approx.)' })
    assert.deepEqual(ids(await list({ q: '$5 (approx.)' })), [fx.ids.ofB])
    assert.equal((await list({ q: '.*' })).body.data.conversations.length, 0, 'a regex is not run')
    assert.deepEqual(ids(await list({ q: '$5 (approx.)' }, fx.tokens.agentA)), [], 'agent A cannot find agent B\'s chat')
  })

  test('sorts by urgency, most urgent first, and pages that order', async () => {
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { priority: 'low' })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { priority: 'urgent' })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.queue }, { priority: 'medium' })
    const all = await list({ sort: 'urgency' })
    assert.deepEqual(ids(all).slice(0, 3), [fx.ids.ofB, fx.ids.queue, fx.ids.ofA])
    const firstPage = await list({ sort: 'urgency', limit: 2 })
    assert.deepEqual(ids(firstPage), [fx.ids.ofB, fx.ids.queue])
    const secondPage = await list({ sort: 'urgency', limit: 2, before: firstPage.body.data.nextCursor })
    assert.deepEqual(ids(secondPage).slice(0, 1), [fx.ids.ofA])
    assert.equal(ids(secondPage).includes(fx.ids.ofB), false)
  })
})

describe('GET /conversations/messages', () => {
  test('returns the newest page oldest-first and pages back with `before`', async () => {
    await addMany(fx.ids.ofA, 9)
    const first = await thread({ conversationId: fx.ids.ofA, limit: 4 })
    assert.equal(first.status, 200, first.body.message)
    assert.equal(first.body.data.hasMore, true)
    assert.deepEqual(first.body.data.messages.map((message) => message.text), ['m6', 'm7', 'm8', 'm9'])

    const second = await thread({ conversationId: fx.ids.ofA, limit: 4, before: first.body.data.messages[0].id })
    assert.deepEqual(second.body.data.messages.map((message) => message.text), ['m2', 'm3', 'm4', 'm5'])
    assert.equal(second.body.data.hasMore, true)

    const third = await thread({ conversationId: fx.ids.ofA, limit: 4, before: second.body.data.messages[0].id })
    assert.deepEqual(third.body.data.messages.map((message) => message.text), ['Hello from Contact ca', 'm1'])
    assert.equal(third.body.data.hasMore, false)
  })

  test('shows the signed-in agent as "You", includes notes and hides internal ids', async () => {
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'reply' })
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'note', isPrivate: true })
    const mine = await thread({ conversationId: fx.ids.ofA }, fx.tokens.agentA)
    assert.deepEqual(mine.body.data.messages.map((message) => [message.text, message.author, message.isPrivate]), [
      ['Hello from Contact ca', undefined, false],
      ['reply', 'You', false],
      ['note', 'You', true],
    ])
    assert.equal(mine.body.data.messages[1].authorId, undefined)
    assert.equal(mine.body.data.messages[1].conversationId, fx.ids.ofA)
    assert.equal(typeof mine.body.data.messages[1].createdAt, 'number')
    const seenByAdmin = await thread({ conversationId: fx.ids.ofA })
    assert.equal(seenByAdmin.body.data.messages[1].author, 'Agent A')
  })

  test('a conversation outside the agent\'s scope looks missing; bad ids and cursors are rejected', async () => {
    assert.equal((await thread({ conversationId: fx.ids.ofB }, fx.tokens.agentA)).status, 404)
    assert.equal((await thread({ conversationId: fx.ids.ofA, before: fx.ids.ofA })).status, 200, 'unknown cursor starts from the newest')
    assert.equal((await thread({ conversationId: 'nope' })).status, 400)
    assert.equal((await thread({ conversationId: fx.ids.ofA, before: 'nope' })).status, 400)
    assert.equal((await thread({ conversationId: fx.ids.ofA, limit: 1000 })).status, 400)
    assert.equal((await api().get('/v1/conversations/messages').query({ conversationId: fx.ids.ofA })).status, 401)
    assert.equal((await thread({ conversationId: fx.ids.ofA }, fx.tokens.publicUser)).status, 403)
  })
})

describe('GET /conversations/overview', () => {
  test('counts open, pending, unassigned and unattended over every conversation, and lists who waits longest', async () => {
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofB }, { status: 'pending' })
    await ctx.seedMessage(fx.ids.ofA, { sender: 'agent', text: 'answered', author: 'Agent A' })
    await ctx.models.Conversation.updateOne({ _id: fx.ids.queue }, { 'lastPublicMessage.createdAt': new Date(Date.now() - 3600000) })

    const res = await api().get('/v1/conversations/overview').set(as(fx.tokens.admin))
    assert.equal(res.status, 200, res.body.message)
    const overview = res.body.data
    assert.equal(overview.open, 4)
    assert.equal(overview.pending, 1)
    assert.equal(overview.unassigned, 1)
    assert.equal(overview.unattended, 3, 'ofA is answered; queue, named and ofAdmin wait on the customer')
    assert.equal(overview.unassignedUnattended, 1)
    assert.equal(overview.attention[0].id, fx.ids.queue, 'longest wait first')
    assert.equal(overview.attention.length, 3)
    const workload = Object.fromEntries(overview.workload.map((row) => [row.assigneeId, row]))
    assert.deepEqual(workload[fx.users.agentA.id], { assigneeId: fx.users.agentA.id, open: 1, unattended: 0 })
    assert.equal(workload[fx.users.admin.id].unattended, 1)
  })

  test('an agent only counts their own scope; the public user is refused', async () => {
    const res = await api().get('/v1/conversations/overview').set(as(fx.tokens.agentA))
    assert.equal(res.body.data.open, 2)
    assert.equal(res.body.data.unassigned, 1)
    assert.equal(res.body.data.withUnread, 2, 'both conversations in this agent scope have a message nobody read')
    await ctx.models.Conversation.updateOne({ _id: fx.ids.ofA }, { unread: 0 })
    assert.equal((await api().get('/v1/conversations/overview').set(as(fx.tokens.agentA))).body.data.withUnread, 1)
    assert.equal((await api().get('/v1/conversations/overview').set(as(fx.tokens.publicUser))).status, 403)
    assert.equal((await api().get('/v1/conversations/overview')).status, 401)
  })
})

describe('GET /conversations/overview trend', () => {
  /** Midnight of today, midnight of yesterday and the same time of day yesterday, as the server works them out. */
  const windows = () => {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    const startOfYesterday = new Date(startOfToday)
    startOfYesterday.setDate(startOfYesterday.getDate() - 1)
    const elapsed = Date.now() - startOfToday.getTime()
    return { startOfYesterday, inside: new Date(startOfYesterday.getTime() + elapsed / 2), late: new Date(startOfYesterday.getTime() + elapsed + 1800000), elapsed }
  }
  const set = (id, fields) => ctx.models.Conversation.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: fields })

  test('compares what started and what was resolved today with the same stretch of yesterday', async (t) => {
    const { startOfYesterday, inside, late, elapsed } = windows()
    if (elapsed < 5000) return t.skip('just after midnight there is no stretch of today to compare')
    // Started yesterday inside the window / the day before yesterday (outside): only the first one counts for "yesterday".
    await set(fx.ids.ofA, { createdAt: inside })
    await set(fx.ids.ofB, { createdAt: new Date(startOfYesterday.getTime() - 3600000) })
    // Resolved today / resolved yesterday inside the window.
    await set(fx.ids.queue, { status: 'resolved', resolvedAt: new Date() })
    await set(fx.ids.named, { status: 'resolved', resolvedAt: inside })
    // Resolved yesterday but later in the day than it is now: not part of the fair comparison (only possible before 23:30).
    if (elapsed < 23 * 3600000) await set(fx.ids.ofAdmin, { status: 'resolved', resolvedAt: late })

    const res = await api().get('/v1/conversations/overview').set(as(fx.tokens.admin))
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual(res.body.data.trend, {
      created: { today: 3, yesterday: 1 },
      resolved: { today: 1, yesterday: 1 },
    })
    assert.equal(res.body.data.resolvedToday, 1, 'the existing figure is unchanged')
  })

  test('is all zeros when nothing happened', async () => {
    await ctx.models.Conversation.deleteMany({})
    const empty = await api().get('/v1/conversations/overview').set(as(fx.tokens.admin))
    assert.deepEqual(empty.body.data.trend, { created: { today: 0, yesterday: 0 }, resolved: { today: 0, yesterday: 0 } })
  })

  test("an agent's trend leaves out other people's conversations", async () => {
    const res = await api().get('/v1/conversations/overview').set(as(fx.tokens.agentA))
    assert.equal(res.body.data.trend.created.today, 2, 'their own conversation and the unassigned queue, not the others')
  })
})

describe('website visitor', () => {
  test('sees only public messages when the chat reloads', async () => {
    await ctx.seedMessage(fx.ids.ofA, { sender: 'agent', text: 'public reply', author: 'Agent A' })
    await ctx.seedMessage(fx.ids.ofA, { sender: 'agent', text: 'internal', isPrivate: true })
    const res = await api().get('/v1/widget/chat').set('X-Visitor-Token', ctx.helper.generateVisitorToken(fx.ids.ofA))
    assert.deepEqual(res.body.data.messages.map((message) => message.text), ['Hello from Contact ca', 'public reply'])
  })
})

describe('deleting a contact', () => {
  test('removes their conversations and every message of them', async () => {
    const res = await api().post('/v1/contacts/delete').set(as(fx.tokens.admin)).send({ id: String(fx.conversations.ofA.contact) })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids.ofA }), 0)
    assert.equal(await ctx.models.Message.countDocuments({ conversation: fx.ids.ofB }), 1, 'other chats keep theirs')
  })

  test('history shows count, preview and times from the summary', async () => {
    await ctx.seedMessage(fx.ids.ofA, { sender: 'agent', text: 'second', author: 'Agent A' })
    const res = await api().post('/v1/contacts/history').set(as(fx.tokens.admin)).send({ contactId: String(fx.conversations.ofA.contact) })
    assert.equal(res.status, 200, res.body.message)
    const [item] = res.body.data
    assert.equal(item.messageCount, 2)
    assert.equal(item.preview, 'second')
    assert.equal(typeof item.startedAt, 'number')
    assert.equal(typeof item.lastMessageAt, 'number')
  })
})

describe('migration of embedded messages', () => {
  test('moves them to the messages collection, fills the summary and can run twice', async () => {
    const { migrateMessages } = await ctx.load('scripts/migrateMessages.js')
    const contact = fx.conversations.ofA.contact
    const at = (minutes) => new Date(Date.UTC(2026, 2, 1, 10, minutes))
    const embedded = [
      { _id: new mongoose.Types.ObjectId(), sender: 'contact', text: 'hello', createdAt: at(0) },
      { _id: new mongoose.Types.ObjectId(), sender: 'agent', text: 'a note', isPrivate: true, author: 'Agent A', createdAt: at(1) },
      { _id: new mongoose.Types.ObjectId(), sender: 'agent', text: 'hi!', author: 'Agent A', authorId: fx.users.agentA._id, createdAt: at(2) },
      { _id: new mongoose.Types.ObjectId(), sender: 'contact', text: 'thanks', externalId: 'mid.9', createdAt: at(3) },
    ]
    const _id = new mongoose.Types.ObjectId()
    await mongoose.connection.collection('conversations').insertOne({
      _id, contact, inbox: 'Messenger', status: 'open', assignee: null, assigneeName: null, labels: [], priority: 'none', unread: 0,
      messages: embedded, lastMessageAt: at(3), createdAt: at(0), updatedAt: at(3),
    })

    assert.deepEqual(await migrateMessages(), { conversations: 1, messages: 4 })
    const raw = await mongoose.connection.collection('conversations').findOne({ _id })
    assert.equal(raw.messages, undefined)
    assert.equal(raw.messageCount, 4)
    assert.equal(raw.firstMessage.text, 'hello')
    assert.equal(raw.lastMessage.text, 'thanks')
    assert.equal(raw.lastPublicMessage.text, 'thanks')
    assert.deepEqual(raw.firstReplyAt, at(2), 'the first public team reply, not the note')

    const moved = await ctx.messagesOf(_id)
    assert.deepEqual(moved.map((message) => message.text), ['hello', 'a note', 'hi!', 'thanks'])
    assert.deepEqual(moved.map((message) => String(message._id)), embedded.map((message) => String(message._id)))
    assert.equal(moved[1].isPrivate, true)
    assert.equal(moved[3].externalId, 'mid.9')

    assert.deepEqual(await migrateMessages(), { conversations: 0, messages: 0 })
    assert.equal(await ctx.models.Message.countDocuments({ conversation: _id }), 4)
  })

  test('finishes a half-done run without duplicating messages', async () => {
    const { migrateMessages } = await ctx.load('scripts/migrateMessages.js')
    const first = { _id: new mongoose.Types.ObjectId(), sender: 'contact', text: 'one', createdAt: new Date(Date.UTC(2026, 2, 1, 9, 0)) }
    const second = { _id: new mongoose.Types.ObjectId(), sender: 'contact', text: 'two', createdAt: new Date(Date.UTC(2026, 2, 1, 9, 1)) }
    const _id = new mongoose.Types.ObjectId()
    await mongoose.connection.collection('conversations').insertOne({
      _id, contact: fx.conversations.ofA.contact, inbox: 'Website', status: 'open', labels: [], priority: 'none', unread: 0, messages: [first, second],
      lastMessageAt: second.createdAt, createdAt: first.createdAt, updatedAt: second.createdAt,
    })
    // An earlier run saved the first message and stopped before removing the embedded array.
    await ctx.models.Message.collection.insertOne({ ...first, conversation: _id, isPrivate: false, source: null })

    assert.deepEqual(await migrateMessages(), { conversations: 1, messages: 2 })
    assert.deepEqual((await ctx.messagesOf(_id)).map((message) => message.text), ['one', 'two'])
  })
})

describe('Messenger webhook', () => {
  const secret = 'test-app-secret'
  const event = (mid, text) => ({
    object: 'page',
    entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'PSID1' }, timestamp: Date.now(), message: { mid, text } }] }],
  })
  const deliver = (body) => {
    const raw = JSON.stringify(body)
    const signature = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`
    return api().post('/v1/webhooks/messenger').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(raw)
  }

  beforeEach(async () => {
    const { default: Channel } = await ctx.load('models/channel.model.js')
    await Channel.deleteMany({})
    await Channel.create({ type: 'messenger', verifyToken: 'v', pageId: 'PAGE1', appSecret: secret, pageAccessToken: 'token' })
    // Known contact, so the webhook does not ask Meta for the profile name.
    await ctx.models.Contact.create({ name: 'Fb User', messengerId: 'PSID1' })
  })

  test('a customer message opens a conversation with its first message in the messages collection', async () => {
    const res = await deliver(event('mid.1', 'Is this in stock?'))
    assert.equal(res.status, 200)
    const saved = await ctx.models.Conversation.findOne({ inbox: 'Messenger' })
    assert.equal(saved.messageCount, 1)
    assert.equal(saved.unread, 1)
    assert.equal(saved.lastMessage.text, 'Is this in stock?')
    assert.deepEqual((await ctx.messagesOf(saved._id)).map((message) => [message.text, message.externalId]), [['Is this in stock?', 'mid.1']])
  })

  test('a retried delivery is not saved twice and a new message joins the same conversation', async () => {
    await deliver(event('mid.1', 'Hello'))
    await deliver(event('mid.1', 'Hello'))
    await deliver(event('mid.2', 'Anyone there?'))
    const conversations = await ctx.models.Conversation.find({ inbox: 'Messenger' })
    assert.equal(conversations.length, 1)
    assert.equal(conversations[0].messageCount, 2)
    assert.deepEqual((await ctx.messagesOf(conversations[0]._id)).map((message) => message.text), ['Hello', 'Anyone there?'])
    assert.equal(conversations[0].unread, 2)
  })

  test('an unsigned delivery is refused and saves nothing', async () => {
    const res = await api().post('/v1/webhooks/messenger').send(event('mid.9', 'spoof'))
    assert.notEqual(res.status, 200)
    assert.equal(await ctx.models.Message.countDocuments({ externalId: 'mid.9' }), 0)
  })
})
