// End-to-end tests of the notification bell: who is notified (customer message, assignment, mention), that notifications are saved before
// they are pushed and survive offline / refresh, that repeats are merged, nobody is notified about their own action, reading is
// idempotent and per user, history is paged, and a teammate never sees notifications of a conversation they cannot open.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let conversationService
let Notification

before(async () => {
  ctx = await startTestServer()
  conversationService = await ctx.load('services/conversationService.js')
  Notification = (await ctx.load('models/notification.model.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await Notification.deleteMany({})
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })

/** Waits until `check` returns something truthy (notifications are written a moment after the message that caused them). */
const waitFor = async (check, label = 'condition') => {
  const until = Date.now() + 4000
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > until) assert.fail(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 200))

/** The notifications a user has in the database, newest first. */
const rowsOf = (user, filter = {}) => Notification.find({ recipientId: user._id, ...filter }).sort({ createdAt: -1 })

/** A customer message arrives on `conversationId` (the way the channels do it: saved, then pushed to the agents with notify). */
const customerWrites = async (conversationId, text) => {
  const conversation = await ctx.models.Conversation.findById(conversationId).populate('contact')
  const message = await ctx.seedMessage(conversationId, { sender: 'contact', text })
  await conversationService.broadcastToAgents(conversation, true, conversation, message)
  return message
}

const list = (token, query = '') => api().get(`/v1/notifications/list${query}`).set(as(token))
const unread = async (token) => (await api().get('/v1/notifications/unread-count').set(as(token))).body.data.unreadCount

/** Records the notification events an inbox socket receives. */
const listen = (socket) => {
  const events = []
  socket.on('notification:new', (payload) => events.push({ event: 'new', payload }))
  socket.on('notification:count', (payload) => events.push({ event: 'count', payload }))
  return events
}

describe('who is notified of a customer message', () => {
  test('a new website chat in the queue notifies admins and agents with queue access, saved even though nobody is online', async () => {
    const res = await api().post('/v1/widget/chat/start').send({ name: 'Nia', email: 'nia@customer.io', text: 'Need help' })
    assert.equal(res.status, 201)
    const conversationId = res.body.data.conversation.id
    const { admin, agentA, agentB, inactiveAgent, publicUser } = fx.users

    for (const user of [admin, agentA, agentB]) {
      const rows = await waitFor(async () => {
        const found = await rowsOf(user)
        return found.length ? found : null
      }, `notification of ${user.name}`)
      assert.equal(rows.length, 1)
      assert.equal(rows[0].type, 'new_message')
      assert.equal(String(rows[0].conversationId), conversationId)
      assert.equal(rows[0].isRead, false)
      assert.equal(rows[0].readAt, null)
      assert.match(rows[0].message, /Need help/)
    }
    await settle()
    assert.equal((await rowsOf(inactiveAgent)).length, 0)
    assert.equal((await rowsOf(publicUser)).length, 0)
  })

  test('a message on an assigned conversation notifies only its assignee', async () => {
    await customerWrites(fx.ids.ofA, 'Where is my order?')
    await waitFor(async () => (await rowsOf(fx.users.agentA)).length, 'agent A notification')
    await settle()
    assert.equal((await rowsOf(fx.users.agentB)).length, 0)
    assert.equal((await rowsOf(fx.users.admin)).length, 0)
  })

  test('private notes and teammates\' replies do not notify anyone about a customer message', async () => {
    const conversation = await ctx.models.Conversation.findById(fx.ids.ofA).populate('contact')
    const note = await ctx.seedMessage(fx.ids.ofA, { sender: 'agent', text: 'internal', isPrivate: true, author: 'Agent A', authorId: fx.users.agentA._id })
    await conversationService.broadcastToAgents(conversation, true, conversation, note)
    await settle()
    assert.equal(await Notification.countDocuments({}), 0)
  })
})

describe('duplicates and self-notifications', () => {
  test('repeated customer messages merge into one unread notification whose count grows', async () => {
    await Promise.all(['one', 'two', 'three'].map((text) => customerWrites(fx.ids.ofA, text)))
    await waitFor(async () => (await rowsOf(fx.users.agentA, { count: 3 })).length, 'merged notification')
    const rows = await rowsOf(fx.users.agentA)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].count, 3)
    assert.equal(await unread(fx.tokens.agentA), 1)
  })

  test('after it is read, the next message starts a new notification', async () => {
    await customerWrites(fx.ids.ofA, 'first')
    const [first] = await waitFor(async () => {
      const found = await rowsOf(fx.users.agentA)
      return found.length ? found : null
    })
    await api().post('/v1/notifications/read').set(as(fx.tokens.agentA)).send({ id: first.id })
    await customerWrites(fx.ids.ofA, 'second')
    await waitFor(async () => (await rowsOf(fx.users.agentA)).length === 2, 'second notification')
    assert.equal(await unread(fx.tokens.agentA), 1)
  })

  test('assigning a conversation to yourself notifies nobody; assigning it to someone else notifies them', async () => {
    await ctx.connectAgent(fx.tokens.agentA)
    const self = await api().post('/v1/conversations/assign').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.queue, assigneeId: fx.users.agentA.id })
    assert.equal(self.status, 200, self.body.message)
    await settle()
    assert.equal(await Notification.countDocuments({ type: 'conversation_assigned' }), 0)

    const other = await api().post('/v1/conversations/assign').set(as(fx.tokens.admin)).send({ conversationId: fx.ids.ofAdmin, assigneeId: fx.users.agentA.id })
    assert.equal(other.status, 200, other.body.message)
    const rows = await waitFor(async () => {
      const found = await rowsOf(fx.users.agentA, { type: 'conversation_assigned' })
      return found.length ? found : null
    }, 'assignment notification')
    assert.equal(String(rows[0].senderId), fx.users.admin.id)
    assert.match(rows[0].message, /Admin/)
  })

  test('a mention notifies the mentioned teammate, never the author, and not someone who cannot open the conversation', async () => {
    // Agent A's conversation: the admin can open it (admins see everything), agent B cannot.
    await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: '@Admin and @AgentB please look, @a too', isPrivate: true })
    const rows = await waitFor(async () => {
      const found = await rowsOf(fx.users.admin, { type: 'mention' })
      return found.length ? found : null
    }, 'mention of the admin')
    assert.equal(rows.length, 1)
    assert.equal(String(rows[0].senderId), fx.users.agentA.id)
    await settle()
    assert.equal((await rowsOf(fx.users.agentB)).length, 0)
    assert.equal((await rowsOf(fx.users.agentA, { type: 'mention' })).length, 0)
  })
})

describe('the API', () => {
  test('needs a sign-in and an inbox role', async () => {
    assert.equal((await api().get('/v1/notifications/list')).status, 401)
    assert.equal((await api().get('/v1/notifications/list').set(as(fx.tokens.publicUser))).status, 403)
    assert.equal((await api().post('/v1/notifications/read-all').set(as(fx.tokens.publicUser))).status, 403)
  })

  test('each user lists, counts and reads only their own notifications', async () => {
    await customerWrites(fx.ids.ofA, 'for A')
    await customerWrites(fx.ids.ofB, 'for B')
    await waitFor(async () => (await Notification.countDocuments({})) === 2, 'both notifications')

    const a = await list(fx.tokens.agentA)
    assert.equal(a.status, 200, a.body.message)
    assert.equal(a.body.data.items.length, 1)
    assert.equal(a.body.data.items[0].conversationId, fx.ids.ofA)
    assert.equal(a.body.data.unreadCount, 1)
    assert.equal(await unread(fx.tokens.agentB), 1)

    // Agent B cannot read A's notification: it answers 404, and it stays unread.
    const mine = a.body.data.items[0]
    assert.equal((await api().post('/v1/notifications/read').set(as(fx.tokens.agentB)).send({ id: mine.id })).status, 404)
    assert.equal(await unread(fx.tokens.agentA), 1)
    assert.equal((await api().post('/v1/notifications/read').set(as(fx.tokens.agentA)).send({ id: 'not-an-id' })).status, 400)
  })

  test('mark as read is idempotent and sets readAt; mark all as read clears the count', async () => {
    await customerWrites(fx.ids.ofA, 'hello')
    const [row] = await waitFor(async () => {
      const found = await rowsOf(fx.users.agentA)
      return found.length ? found : null
    })
    const first = await api().post('/v1/notifications/read').set(as(fx.tokens.agentA)).send({ id: row.id })
    assert.equal(first.status, 200, first.body.message)
    assert.equal(first.body.data.notification.isRead, true)
    assert.ok(first.body.data.notification.readAt)
    assert.equal(first.body.data.unreadCount, 0)
    const again = await api().post('/v1/notifications/read').set(as(fx.tokens.agentA)).send({ id: row.id })
    assert.equal(again.status, 200)

    await customerWrites(fx.ids.ofA, 'another')
    await waitFor(async () => (await unread(fx.tokens.agentA)) === 1, 'unread again')
    const all = await api().post('/v1/notifications/read-all').set(as(fx.tokens.agentA))
    assert.equal(all.status, 200)
    assert.equal(all.body.data.unreadCount, 0)
    assert.equal(await unread(fx.tokens.agentA), 0)
  })

  test('history is paged newest first with a cursor, and unreadOnly hides read ones', async () => {
    const base = Date.now()
    await Notification.insertMany(
      [1, 2, 3, 4, 5].map((n) => ({
        recipientId: fx.users.agentA._id,
        // one unread row per kind and conversation is the rule, so the three unread ones differ in kind
        type: ['new_message', 'new_message', 'new_message', 'mention', 'conversation_assigned'][n - 1],
        title: 'Title',
        message: `m${n}`,
        conversationId: fx.conversations.ofA._id,
        isRead: n <= 2,
        createdAt: new Date(base - (6 - n) * 1000),
      })),
    )
    const seen = []
    let cursor = ''
    for (let guard = 0; guard < 5; guard += 1) {
      const res = await list(fx.tokens.agentA, `?limit=2${cursor ? `&before=${cursor}` : ''}`)
      assert.equal(res.status, 200, res.body.message)
      seen.push(...res.body.data.items.map((item) => item.message))
      if (!res.body.data.hasMore) break
      cursor = res.body.data.nextCursor
    }
    assert.deepEqual(seen, ['m5', 'm4', 'm3', 'm2', 'm1'])
    const onlyUnread = await list(fx.tokens.agentA, '?unreadOnly=true')
    assert.deepEqual(onlyUnread.body.data.items.map((item) => item.message), ['m5', 'm4', 'm3'])
    assert.equal((await list(fx.tokens.agentA, '?before=garbage')).status, 400)
  })

  test('a notification of a conversation the user can no longer open is hidden and not counted', async () => {
    await customerWrites(fx.ids.ofA, 'hello')
    await waitFor(async () => (await rowsOf(fx.users.agentA)).length, 'notification')
    assert.equal(await unread(fx.tokens.agentA), 1)
    // The conversation is handed to agent B (who must be online to take it): agent A loses access.
    await ctx.connectAgent(fx.tokens.agentB)
    const moved = await api().post('/v1/conversations/assign').set(as(fx.tokens.admin)).send({ conversationId: fx.ids.ofA, assigneeId: fx.users.agentB.id })
    assert.equal(moved.status, 200, moved.body.message)
    assert.equal(await unread(fx.tokens.agentA), 0)
    assert.equal((await list(fx.tokens.agentA)).body.data.items.length, 0)
    await waitFor(async () => (await rowsOf(fx.users.agentB, { type: 'conversation_assigned' })).length, 'notification of the new assignee')
  })

  test('opening the conversation (marking it read) reads its notifications', async () => {
    await customerWrites(fx.ids.ofA, 'hello')
    await waitFor(async () => (await unread(fx.tokens.agentA)) === 1, 'unread notification')
    const res = await api().post('/v1/conversations/read').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA })
    assert.equal(res.status, 200, res.body.message)
    await waitFor(async () => (await unread(fx.tokens.agentA)) === 0, 'notification read')
  })
})

describe('real time', () => {
  test('the notification is saved before it is pushed, and the push carries the new unread count', async () => {
    const socket = await ctx.connectAgent(fx.tokens.agentA)
    const events = listen(socket)
    let savedWhenPushed = null
    socket.on('notification:new', async ({ notification }) => {
      savedWhenPushed = await Notification.exists({ _id: notification.id })
    })
    await customerWrites(fx.ids.ofA, 'live one')
    await waitFor(() => events.find((entry) => entry.event === 'new'), 'live notification')
    await settle()
    const live = events.find((entry) => entry.event === 'new').payload
    assert.equal(live.unreadCount, 1)
    assert.equal(live.notification.type, 'new_message')
    assert.equal(live.notification.conversationId, fx.ids.ofA)
    assert.ok(savedWhenPushed, 'the row existed when the event arrived')
  })

  test('only the recipient\'s sockets hear it; reading in one tab updates the count in another', async () => {
    const [aTab1, aTab2, b] = await Promise.all([ctx.connectAgent(fx.tokens.agentA), ctx.connectAgent(fx.tokens.agentA), ctx.connectAgent(fx.tokens.agentB)])
    const [tab1, tab2, bEvents] = [aTab1, aTab2, b].map(listen)
    await customerWrites(fx.ids.ofA, 'hi')
    await waitFor(() => tab1.some((entry) => entry.event === 'new') && tab2.some((entry) => entry.event === 'new'), 'both tabs notified')
    await settle()
    assert.equal(bEvents.length, 0)

    const [row] = await rowsOf(fx.users.agentA)
    await api().post('/v1/notifications/read').set(as(fx.tokens.agentA)).send({ id: row.id })
    const counted = await waitFor(() => tab2.find((entry) => entry.event === 'count'), 'count pushed to the other tab')
    assert.equal(counted.payload.unreadCount, 0)
  })

  test('an offline teammate finds the notification after signing in (nothing lost on refresh)', async () => {
    await customerWrites(fx.ids.ofB, 'while you were away')
    await waitFor(async () => (await rowsOf(fx.users.agentB)).length, 'saved while offline')
    // A fresh page load: no socket yet, only the API.
    const res = await list(fx.tokens.agentB)
    assert.equal(res.body.data.items.length, 1)
    assert.equal(res.body.data.items[0].isRead, false)
    assert.equal(res.body.data.unreadCount, 1)
  })
})

describe('opening the exact conversation of a notification', () => {
  test('GET /conversations/get returns it for someone who may open it and 404 for anyone else', async () => {
    const ok = await api().get(`/v1/conversations/get?conversationId=${fx.ids.ofA}`).set(as(fx.tokens.agentA))
    assert.equal(ok.status, 200, ok.body.message)
    assert.equal(ok.body.data.id, fx.ids.ofA)
    assert.equal(ok.body.data.assignee, 'me')
    assert.equal(ok.body.data.contact.name, 'Contact ca')
    // The admin may open anything; another agent may not open a colleague's conversation; the queue is open to agents.
    assert.equal((await api().get(`/v1/conversations/get?conversationId=${fx.ids.ofA}`).set(as(fx.tokens.admin))).status, 200)
    assert.equal((await api().get(`/v1/conversations/get?conversationId=${fx.ids.ofA}`).set(as(fx.tokens.agentB))).status, 404)
    assert.equal((await api().get(`/v1/conversations/get?conversationId=${fx.ids.queue}`).set(as(fx.tokens.agentB))).status, 200)
    assert.equal((await api().get('/v1/conversations/get?conversationId=nope').set(as(fx.tokens.agentA))).status, 400)
    assert.equal((await api().get(`/v1/conversations/get?conversationId=${fx.ids.ofA}`)).status, 401)
  })
})
