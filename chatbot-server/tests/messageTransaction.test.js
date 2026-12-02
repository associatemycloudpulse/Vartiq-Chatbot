// Tests for saving a message and the conversation's preview (message count, last message) in one MongoDB transaction:
// a failure stores neither, and writers racing on the same conversation all succeed with consistent counts.
// Run with `npm test`.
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

describe('saveMessage', () => {
  test('a failure after the message was created stores neither the message nor the preview', async () => {
    const { saveMessage } = await ctx.load('services/messageService.js')
    const conversation = await ctx.models.Conversation.findById(fx.ids.ofA)
    const before = await ctx.models.Message.countDocuments({ conversation: conversation._id })

    await assert.rejects(
      saveMessage(conversation, { sender: 'agent', text: 'Never saved' }, () => {
        throw new Error('boom')
      }),
      /boom/,
    )
    assert.equal(await ctx.models.Message.countDocuments({ conversation: conversation._id }), before, 'no orphan message')
    const stored = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(stored.messageCount, 1)
    assert.equal(stored.lastMessage.text, `Hello from Contact ca`)
  })

  test('a duplicate Messenger message id saves nothing and keeps the error code', async () => {
    const { saveMessage } = await ctx.load('services/messageService.js')
    const first = await ctx.models.Conversation.findById(fx.ids.ofA)
    await saveMessage(first, { sender: 'contact', text: 'Once', externalId: 'm-1' })
    const again = await ctx.models.Conversation.findById(fx.ids.ofA)
    await assert.rejects(saveMessage(again, { sender: 'contact', text: 'Twice', externalId: 'm-1' }), (err) => err.code === 11000)
    assert.equal((await ctx.models.Conversation.findById(fx.ids.ofA)).messageCount, 2)
    assert.equal(await ctx.models.Message.countDocuments({ conversation: first._id, externalId: 'm-1' }), 1)
  })

  test('replies sent at the same moment to one conversation all succeed and the count matches the thread', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: `Reply ${index}` }),
      ),
    )
    assert.deepEqual(results.map((res) => res.status), Array(10).fill(201))
    const stored = await ctx.models.Conversation.findById(fx.ids.ofA)
    assert.equal(stored.messageCount, 11, 'the first message plus ten replies')
    assert.equal(await ctx.models.Message.countDocuments({ conversation: stored._id }), 11)
  })

  test('a customer message and an agent reply at the same moment both land and both update the conversation', async () => {
    const visitor = await api().post('/v1/widget/chat/start').send({ name: 'Nia', email: 'nia@customer.io', text: 'Hi' })
    assert.equal(visitor.status, 201, visitor.body.message)
    const conversationId = visitor.body.data.conversation.id
    const token = visitor.body.data.visitorToken

    const [sent, received] = await Promise.all([
      api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId, text: 'Agent reply' }),
      api().post('/v1/widget/chat/messages').set('X-Visitor-Token', token).send({ text: 'Customer again' }),
    ])
    assert.equal(sent.status, 201, sent.body.message)
    assert.equal(received.status, 201, received.body.message)
    const stored = await ctx.models.Conversation.findById(conversationId)
    assert.equal(stored.messageCount, 3)
    assert.equal(await ctx.models.Message.countDocuments({ conversation: conversationId }), 3)
    // Whichever won, the stored preview is the newest message and unread follows the order (0 if the agent was last, else 1).
    const newest = await ctx.models.Message.findOne({ conversation: conversationId }).sort({ createdAt: -1, _id: -1 })
    assert.equal(stored.lastMessage.text, newest.text)
    assert.equal(stored.unread, newest.sender === 'agent' ? 0 : 1)
  })
})
