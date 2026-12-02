// REST tests for the inbox: who may list, reply to, add notes on, change status of, assign and mark read which
// conversation, plus authentication edge cases. Existing message behaviour (replies reach the visitor, private notes
// never do) is covered too. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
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
const listIds = async (token) => {
  const res = await api().get('/v1/conversations/list').set(as(token))
  assert.equal(res.status, 200, res.body.message)
  return res.body.data.conversations.map((conversation) => conversation.id).sort()
}

// Every conversation endpoint with a valid body for `conversationId`.
const ENDPOINTS = [
  { method: 'get', path: '/v1/conversations/list', body: () => undefined },
  { method: 'post', path: '/v1/conversations/send-message', body: (id) => ({ conversationId: id, text: 'Hi' }) },
  { method: 'post', path: '/v1/conversations/status', body: (id) => ({ conversationId: id, status: 'resolved' }) },
  { method: 'post', path: '/v1/conversations/assign', body: (id) => ({ conversationId: id, assigneeId: fx.users.agentA.id }) },
  { method: 'post', path: '/v1/conversations/read', body: (id) => ({ conversationId: id }) },
]
const call = ({ method, path, body }, id, headers = {}) => {
  const req = api()[method](path).set(headers)
  const payload = body(id)
  return payload ? req.send(payload) : req
}

describe('authentication on every conversation endpoint', () => {
  for (const endpoint of ENDPOINTS) {
    test(`${endpoint.path}: no token -> 401`, async () => {
      const res = await call(endpoint, fx.ids.ofA)
      assert.equal(res.status, 401)
      assert.equal(res.body.success, false)
    })

    test(`${endpoint.path}: forged / foreign tokens -> 401`, async () => {
      const forged = jwt.sign({ id: fx.users.admin.id }, 'not-the-server-secret')
      const visitorToken = ctx.helper.generateVisitorToken(fx.ids.ofA)
      const expired = jwt.sign({ id: fx.users.admin.id, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET)
      const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
      const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: fx.users.admin.id })}.`
      for (const token of [forged, visitorToken, expired, unsigned, 'garbage']) {
        const res = await call(endpoint, fx.ids.ofA, as(token))
        assert.equal(res.status, 401, `token ${token.slice(0, 16)}…`)
      }
    })

    test(`${endpoint.path}: inactive agent -> 401`, async () => {
      const res = await call(endpoint, fx.ids.ofA, as(fx.tokens.inactiveAgent))
      assert.equal(res.status, 401)
    })

    test(`${endpoint.path}: public user role -> 403`, async () => {
      const res = await call(endpoint, fx.ids.ofA, as(fx.tokens.publicUser))
      assert.equal(res.status, 403)
    })
  }

  test('an agent deactivated after signing in loses access immediately', async () => {
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { status: 'inactive' })
    const res = await api().get('/v1/conversations/list').set(as(fx.tokens.agentA))
    assert.equal(res.status, 401)
  })
})

describe('GET /conversations/list', () => {
  test('admin sees every workspace conversation', async () => {
    assert.deepEqual(await listIds(fx.tokens.admin), Object.values(fx.ids).sort())
  })

  test('agent sees only their assigned conversations and the unassigned queue', async () => {
    assert.deepEqual(await listIds(fx.tokens.agentA), [fx.ids.ofA, fx.ids.queue].sort())
    assert.deepEqual(await listIds(fx.tokens.agentB), [fx.ids.ofB, fx.ids.queue].sort())
  })

  test('a conversation assigned by name to a teammate without an account is not in the queue', async () => {
    assert.ok(!(await listIds(fx.tokens.agentA)).includes(fx.ids.named))
  })

  test('response shape: assignee "me", message summary instead of the thread, no internal fields', async () => {
    const res = await api().get('/v1/conversations/list').set(as(fx.tokens.agentA))
    const own = res.body.data.conversations.find((conversation) => conversation.id === fx.ids.ofA)
    assert.equal(own.assignee, 'me')
    assert.equal(own.contact.name, 'Contact ca')
    assert.equal(own.contactId, String(fx.conversations.ofA.contact))
    assert.equal(own.assigneeName, undefined)
    assert.equal(typeof own.lastMessageAt, 'number')
    assert.equal(own.messages, undefined)
    assert.equal(own.lastMessage.text, 'Hello from Contact ca')
    assert.equal(own.messageCount, 1)
    const queued = res.body.data.conversations.find((conversation) => conversation.id === fx.ids.queue)
    assert.equal(queued.assignee, null)
  })
})

describe('agent access to conversations outside their scope', () => {
  // Agent A must not touch: B's conversation, the admin's, or one assigned by name to someone else.
  const FOREIGN = ['ofB', 'ofAdmin', 'named']

  for (const endpoint of ENDPOINTS.slice(1)) {
    for (const key of FOREIGN) {
      test(`${endpoint.path} on ${key} -> 404 and nothing changes`, async () => {
        const before = (await ctx.models.Conversation.findById(fx.ids[key]).lean())
        const res = await call(endpoint, fx.ids[key], as(fx.tokens.agentA))
        assert.equal(res.status, 404)
        assert.equal(res.body.message, 'Conversation not found.')
        assert.equal(res.body.data, null)
        const afterDoc = await ctx.models.Conversation.findById(fx.ids[key]).lean()
        assert.deepEqual(afterDoc, before)
      })
    }

    test(`${endpoint.path}: an inaccessible id answers exactly like a missing one`, async () => {
      const missing = await call(endpoint, '0123456789abcdef01234567', as(fx.tokens.agentA))
      const foreign = await call(endpoint, fx.ids.ofB, as(fx.tokens.agentA))
      assert.equal(foreign.status, missing.status)
      assert.deepEqual(foreign.body, missing.body)
    })

    test(`${endpoint.path}: operator injection in conversationId -> 400`, async () => {
      for (const conversationId of [{ $ne: null }, { $gt: '' }, ['x'], '']) {
        const res = await api()[endpoint.method](endpoint.path).set(as(fx.tokens.agentA)).send({ ...endpoint.body('x'), conversationId })
        assert.equal(res.status, 400)
      }
    })
  }
})

describe('agent actions on their own and queued conversations', () => {
  for (const key of ['ofA', 'queue']) {
    test(`reply on ${key}: saved as an agent message and returned`, async () => {
      const res = await api()
        .post('/v1/conversations/send-message')
        .set(as(fx.tokens.agentA))
        .send({ conversationId: fx.ids[key], text: '  On it!  ', sender: 'contact', authorId: fx.users.agentB.id, isPrivate: false })
      assert.equal(res.status, 201, res.body.message)
      assert.equal(res.body.data.conversationId, fx.ids[key])
      assert.equal(res.body.data.message.text, 'On it!')
      assert.equal(res.body.data.message.author, 'You')
      assert.equal(res.body.data.message.sender, 'agent')
      assert.equal(res.body.data.message.isPrivate, false)

      const saved = await ctx.models.Conversation.findById(fx.ids[key])
      const message = (await ctx.messagesOf(fx.ids[key])).at(-1)
      assert.equal(message.sender, 'agent')
      assert.equal(String(message.authorId), fx.users.agentA.id)
      assert.equal(message.author, 'Agent A')
      assert.equal(saved.unread, 0)
    })

    test(`private note on ${key}: stored as private and hidden from the visitor`, async () => {
      const res = await api()
        .post('/v1/conversations/send-message')
        .set(as(fx.tokens.agentA))
        .send({ conversationId: fx.ids[key], text: 'Internal: VIP', isPrivate: true })
      assert.equal(res.status, 201, res.body.message)
      assert.equal(res.body.data.message.isPrivate, true)

      const visitor = await api().get('/v1/widget/chat').set('X-Visitor-Token', ctx.helper.generateVisitorToken(fx.ids[key]))
      assert.equal(visitor.status, 200)
      assert.ok(visitor.body.data.messages.every((message) => message.text !== 'Internal: VIP'))
    })

    test(`status on ${key}: open -> pending -> resolved -> open`, async () => {
      for (const status of ['pending', 'resolved', 'open']) {
        const res = await api().post('/v1/conversations/status').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids[key], status })
        assert.equal(res.status, 200, res.body.message)
        assert.equal(res.body.data.status, status)
      }
    })

    test(`mark read on ${key}`, async () => {
      const res = await api().post('/v1/conversations/read').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids[key] })
      assert.equal(res.status, 200)
      assert.equal(res.body.data.unread, 0)
    })
  }

  test('invalid status is rejected', async () => {
    const res = await api().post('/v1/conversations/status').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, status: 'deleted' })
    assert.equal(res.status, 400)
  })

  test('empty or oversized reply is rejected', async () => {
    for (const text of ['', '   ', 'x'.repeat(4001)]) {
      const res = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text })
      assert.equal(res.status, 400)
    }
  })
})

describe('assignment', () => {
  test('agent claims from the queue: it leaves the other agents\' queue', async () => {
    const res = await api()
      .post('/v1/conversations/assign')
      .set(as(fx.tokens.agentA))
      .send({ conversationId: fx.ids.queue, assigneeId: fx.users.agentA.id })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.assignee, 'me')
    assert.ok((await listIds(fx.tokens.agentA)).includes(fx.ids.queue))
    assert.ok(!(await listIds(fx.tokens.agentB)).includes(fx.ids.queue))
    const reply = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentB)).send({ conversationId: fx.ids.queue, text: 'Mine?' })
    assert.equal(reply.status, 404)
  })

  test('agent hands their conversation over: they lose access, the new assignee gains it', async () => {
    // The agent who receives it must be connected to the inbox, or the hand-over is refused.
    await ctx.connectAgent(fx.tokens.agentB)
    const res = await api()
      .post('/v1/conversations/assign')
      .set(as(fx.tokens.agentA))
      .send({ conversationId: fx.ids.ofA, assigneeId: fx.users.agentB.id })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.assignee, 'Agent B')
    assert.ok(!(await listIds(fx.tokens.agentA)).includes(fx.ids.ofA))
    assert.ok((await listIds(fx.tokens.agentB)).includes(fx.ids.ofA))
    const again = await api().post('/v1/conversations/status').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, status: 'resolved' })
    assert.equal(again.status, 404)
  })

  test('two agents claiming the same queued conversation at once: exactly one wins', async () => {
    for (let round = 0; round < 10; round += 1) {
      await ctx.models.Conversation.updateOne({ _id: fx.ids.queue }, { assignee: null, assigneeName: null })
      const claim = (who) =>
        api().post('/v1/conversations/assign').set(as(fx.tokens[who])).send({ conversationId: fx.ids.queue, assigneeId: fx.users[who].id })
      const results = await Promise.all([claim('agentA'), claim('agentB')])
      const statuses = results.map((res) => res.status)
      assert.equal(statuses.filter((status) => status === 200).length, 1, `round ${round}: ${statuses}`)
      const loser = results.find((res) => res.status !== 200)
      assert.ok([404, 409].includes(loser.status), `round ${round}: ${statuses}`)

      const winner = results.indexOf(results.find((res) => res.status === 200)) === 0 ? 'agentA' : 'agentB'
      const saved = await ctx.models.Conversation.findById(fx.ids.queue)
      assert.equal(String(saved.assignee), fx.users[winner].id)
    }
  })

  test('agent cannot pull a teammate\'s conversation to themselves', async () => {
    const res = await api()
      .post('/v1/conversations/assign')
      .set(as(fx.tokens.agentA))
      .send({ conversationId: fx.ids.ofB, assigneeId: fx.users.agentA.id })
    assert.equal(res.status, 404)
    const saved = await ctx.models.Conversation.findById(fx.ids.ofB)
    assert.equal(String(saved.assignee), fx.users.agentB.id)
  })

  test('only active admins/agents can be assignees', async () => {
    for (const assignee of ['inactiveAgent', 'publicUser']) {
      const res = await api()
        .post('/v1/conversations/assign')
        .set(as(fx.tokens.admin))
        .send({ conversationId: fx.ids.queue, assigneeId: fx.users[assignee].id })
      assert.equal(res.status, 400, assignee)
    }
    const unknown = await api()
      .post('/v1/conversations/assign')
      .set(as(fx.tokens.admin))
      .send({ conversationId: fx.ids.queue, assigneeId: '0123456789abcdef01234567' })
    assert.equal(unknown.status, 400)
  })

  test('an admin can never be the assignee, not even for themselves', async () => {
    for (const token of [fx.tokens.admin, fx.tokens.agentA]) {
      const res = await api()
        .post('/v1/conversations/assign')
        .set(as(token))
        .send({ conversationId: fx.ids.queue, assigneeId: fx.users.admin.id })
      assert.equal(res.status, 400)
    }
    assert.equal((await ctx.models.Conversation.findById(fx.ids.queue)).assignee ?? null, null)
  })

  test('admin can reassign any conversation, including name-only ones', async () => {
    // The agent who receives them must be connected to the inbox, or the hand-over is refused.
    await ctx.connectAgent(fx.tokens.agentB)
    for (const key of ['ofA', 'ofB', 'named']) {
      const res = await api()
        .post('/v1/conversations/assign')
        .set(as(fx.tokens.admin))
        .send({ conversationId: fx.ids[key], assigneeId: fx.users.agentB.id })
      assert.equal(res.status, 200, key)
    }
    assert.deepEqual(await listIds(fx.tokens.agentB), [fx.ids.ofA, fx.ids.ofB, fx.ids.named, fx.ids.queue].sort())
  })
})

describe('admin actions on any conversation', () => {
  for (const key of ['ofA', 'ofB', 'queue', 'named', 'ofAdmin']) {
    test(`note, status and read on ${key}; a reply to the customer is refused`, async () => {
      const id = fx.ids[key]
      const auth = as(fx.tokens.admin)
      const reply = await api().post('/v1/conversations/send-message').set(auth).send({ conversationId: id, text: 'Admin reply' })
      assert.equal(reply.status, 403)
      assert.match(reply.body.message, /Admins do not reply to customers/)
      assert.equal(await ctx.models.Message.countDocuments({ conversation: id, sender: 'agent', text: 'Admin reply' }), 0, 'nothing was saved')
      assert.equal((await api().post('/v1/conversations/send-message').set(auth).send({ conversationId: id, text: 'Admin note', isPrivate: true })).status, 201)
      assert.equal((await api().post('/v1/conversations/status').set(auth).send({ conversationId: id, status: 'resolved' })).status, 200)
      assert.equal((await api().post('/v1/conversations/read').set(auth).send({ conversationId: id })).status, 200)
    })
  }
})

describe('other dashboard endpoints stay closed to agents', () => {
  const ADMIN_ONLY = [
    ['get', '/v1/contacts/list'],
    ['post', '/v1/contacts/history'],
    ['get', '/v1/channels'],
    ['get', '/v1/team/agents'],
    ['post', '/v1/team/invite'],
  ]
  for (const [method, path] of ADMIN_ONLY) {
    test(`${method.toUpperCase()} ${path} -> 403 for an agent`, async () => {
      const res = await api()[method](path).set(as(fx.tokens.agentA)).send({ contactId: String(fx.conversations.ofB.contact) })
      assert.equal(res.status, 403)
    })
  }

  test('agents can still load the teammate list for the assign menu', async () => {
    const res = await api().get('/v1/team').set(as(fx.tokens.agentA))
    assert.equal(res.status, 200)
  })
})

describe('website chat still flows into the inbox', () => {
  test('a new website chat lands in the unassigned queue for every agent; a visitor reply reopens it', async () => {
    const start = await api().post('/v1/widget/chat/start').send({ name: 'Nia', email: 'nia@customer.io', text: 'Need help' })
    assert.equal(start.status, 201, start.body.message)
    const { visitorToken, conversation } = start.body.data
    assert.ok((await listIds(fx.tokens.agentA)).includes(conversation.id))
    assert.ok((await listIds(fx.tokens.agentB)).includes(conversation.id))

    const reply = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: conversation.id, text: 'Hello Nia' })
    assert.equal(reply.status, 201)
    await api().post('/v1/conversations/status').set(as(fx.tokens.agentA)).send({ conversationId: conversation.id, status: 'resolved' })

    const visitorMessage = await api().post('/v1/widget/chat/messages').set('X-Visitor-Token', visitorToken).send({ text: 'One more thing' })
    assert.equal(visitorMessage.status, 201)
    assert.equal(visitorMessage.body.data.status, 'open')

    const chat = await api().get('/v1/widget/chat').set('X-Visitor-Token', visitorToken)
    assert.deepEqual(chat.body.data.messages.map((message) => message.text), ['Need help', 'Hello Nia', 'One more thing'])
  })
})

describe('GET /auth/me (dashboard role check)', () => {
  test('returns the signed-in user with the role stored on the server', async () => {
    for (const key of ['admin', 'agentA', 'publicUser']) {
      const res = await api().get('/v1/auth/me').set(as(fx.tokens[key]))
      assert.equal(res.status, 200, key)
      assert.equal(res.body.data.user.id, fx.users[key].id)
      assert.equal(res.body.data.user.role, fx.users[key].role)
      assert.equal(res.body.data.user.password, undefined)
    }
  })

  test('no token, a bad token or an inactive account -> 401', async () => {
    assert.equal((await api().get('/v1/auth/me')).status, 401)
    assert.equal((await api().get('/v1/auth/me').set(as('garbage'))).status, 401)
    assert.equal((await api().get('/v1/auth/me').set(as(fx.tokens.inactiveAgent))).status, 401)
  })
})
