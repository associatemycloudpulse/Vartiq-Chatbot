// Tests for the delivery state of Messenger replies: a reply is saved as 'pending' first, becomes 'sent' or
// 'failed' when Meta answers (it is never lost when sending fails), and a failed one can be sent again, once.
// Meta is replaced by a stub on helpers/messenger.js, so no network is used. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let messenger
let sendCalls
let sendImpl
let messengerChat

before(async () => {
  ctx = await startTestServer()
  ;({ default: messenger } = await ctx.load('helpers/messenger.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  const { default: Channel } = await ctx.load('models/channel.model.js')
  await Channel.deleteMany({})
  await Channel.create({ type: 'messenger', verifyToken: 'v', pageId: 'PAGE1', appSecret: 's', pageAccessToken: 'token' })

  sendCalls = []
  sendImpl = async () => ({ message_id: `mid.${sendCalls.length}` })
  messenger.sendText = async (...args) => {
    sendCalls.push(args)
    return sendImpl(...args)
  }

  const contact = await ctx.models.Contact.create({ name: 'Fb User', messengerId: 'PSID1' })
  const conversation = await ctx.models.Conversation.create({ contact: contact._id, inbox: 'Messenger', assignee: fx.users.agentA._id, assigneeName: 'Agent A' })
  await ctx.seedMessage(conversation.id, { sender: 'contact', text: 'Hi, is this in stock?' })
  messengerChat = conversation.id
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const send = (text, extra = {}, token = fx.tokens.agentA) =>
  api().post('/v1/conversations/send-message').set(as(token)).send({ conversationId: messengerChat, text, ...extra })
const retry = (messageId, token = fx.tokens.agentA) => api().post('/v1/conversations/retry-message').set(as(token)).send({ messageId })
const reload = (id) => ctx.models.Message.findById(id)

/** Waits until `count` sends have reached the (stubbed) Meta API, so a hanging one is really in flight. */
const inFlight = async (count) => {
  for (let tries = 0; tries < 40 && sendCalls.length < count; tries += 1) await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(sendCalls.length, count)
}

/** Waits (up to 2 s) until the saved message reaches `delivery`; the background send takes a moment. */
const settled = async (id, delivery) => {
  for (let tries = 0; tries < 40; tries += 1) {
    const message = await reload(id)
    if (message.delivery === delivery) return message
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(`message never became ${delivery}: it is ${(await reload(id)).delivery}`)
}

describe('sending a Messenger reply', () => {
  test('is saved as pending at once, then marked sent with Meta\'s message id', async () => {
    const res = await send('Yes, 5 left!')
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.message.delivery, 'pending')
    assert.equal(res.body.data.message.deliveryError, undefined)

    const sent = await settled(res.body.data.message.id, 'sent')
    assert.equal(sent.externalId, 'mid.1')
    assert.deepEqual(sendCalls.map((call) => [call[0], call[1], call[2]]), [['PSID1', 'Yes, 5 left!', 'token']])
    const conversation = await ctx.models.Conversation.findById(messengerChat)
    assert.ok(conversation.firstReplyAt, 'a delivered reply is the first reply')
    assert.equal(conversation.lastMessage.text, 'Yes, 5 left!')
  })

  test('a failed send keeps the message, marks it failed with the reason and does not count as a reply', async () => {
    sendImpl = async () => {
      throw new Error('Graph is down')
    }
    const res = await send('Please wait')
    assert.equal(res.status, 201)
    const failed = await settled(res.body.data.message.id, 'failed')
    assert.equal(failed.deliveryError, 'Messenger did not accept the reply. Please try again.')
    assert.equal(failed.externalId, undefined)
    const conversation = await ctx.models.Conversation.findById(messengerChat)
    assert.equal(conversation.messageCount, 2, 'the reply is in the thread')
    assert.equal(conversation.lastMessage.text, 'Please wait')
    assert.equal(conversation.firstReplyAt, null)
  })

  test('the 24-hour window and a disconnected Page give their own readable reasons', async () => {
    sendImpl = async () => {
      throw Object.assign(new Error('window'), { code: 10, subcode: 2018278 })
    }
    const first = await settled((await send('Late reply')).body.data.message.id, 'failed')
    assert.match(first.deliveryError, /24 hours/)

    const { default: Channel } = await ctx.load('models/channel.model.js')
    await Channel.updateOne({ type: 'messenger' }, { pageId: null })
    const second = await settled((await send('No page')).body.data.message.id, 'failed')
    assert.match(second.deliveryError, /not connected/)
  })

  test('the agents get the new state pushed when Meta answers', async () => {
    const { io } = await import('socket.io-client')
    const agent = io(ctx.baseUrl, { auth: { token: fx.tokens.agentA }, transports: ['websocket'] })
    const states = []
    agent.on('conversation:upsert', ({ message }) => message && states.push(message.delivery))
    await new Promise((resolve) => agent.on('connect', resolve))
    try {
      const res = await send('Pushed')
      await settled(res.body.data.message.id, 'sent')
      await new Promise((resolve) => setTimeout(resolve, 200))
      assert.deepEqual(states, ['pending', 'sent'])
    } finally {
      agent.close()
    }
  })

  test('private notes are never sent to Meta and are never pending', async () => {
    const res = await send('internal', { isPrivate: true })
    assert.equal(res.body.data.message.delivery, 'sent')
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(sendCalls.length, 0)
  })

  test('a website chat reply needs no delivery and is sent at once', async () => {
    const res = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, text: 'Hello' })
    assert.equal(res.body.data.message.delivery, 'sent')
    assert.equal(sendCalls.length, 0)
  })
})

describe('retrying a failed reply', () => {
  const failOnce = async () => {
    sendImpl = async () => {
      throw new Error('boom')
    }
    const res = await send('Try me')
    const failed = await settled(res.body.data.message.id, 'failed')
    sendImpl = async () => ({ message_id: 'mid.retry' })
    return failed
  }

  test('sends it again: pending right away, then sent, the error cleared and the same message kept', async () => {
    const failed = await failOnce()
    const res = await retry(failed.id)
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.message.id, failed.id)
    assert.equal(res.body.data.message.delivery, 'pending')
    assert.equal(res.body.data.message.deliveryError, undefined)

    const sent = await settled(failed.id, 'sent')
    assert.equal(sent.externalId, 'mid.retry')
    assert.equal(sent.deliveryError, undefined)
    assert.equal(await ctx.models.Message.countDocuments({ conversation: messengerChat, text: 'Try me' }), 1, 'no duplicate message')
    assert.ok((await ctx.models.Conversation.findById(messengerChat)).firstReplyAt)
  })

  test('two clicks at once send it once', async () => {
    const failed = await failOnce()
    const before = sendCalls.length
    const results = await Promise.all([retry(failed.id), retry(failed.id)])
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409])
    await settled(failed.id, 'sent')
    assert.equal(sendCalls.length - before, 1)
  })

  test('a message that was sent, a fresh pending one, a note or a customer message cannot be retried', async () => {
    const sent = await settled((await send('Delivered')).body.data.message.id, 'sent')
    assert.equal((await retry(sent.id)).status, 409)

    sendImpl = () => new Promise(() => {})
    const callsBefore = sendCalls.length
    const pending = (await send('Slow')).body.data.message
    await inFlight(callsBefore + 1)
    assert.equal((await retry(pending.id)).status, 409)

    const note = (await send('note', { isPrivate: true })).body.data.message
    assert.equal((await retry(note.id)).status, 409)

    const customer = (await ctx.messagesOf(messengerChat))[0]
    assert.equal((await retry(customer.id)).status, 409)
  })

  test('a reply stuck in pending for over a minute (server stopped mid-send) can be retried', async () => {
    sendImpl = () => new Promise(() => {})
    const stuck = (await send('Stuck')).body.data.message
    await inFlight(1)
    await ctx.models.Message.collection.updateOne({ _id: new (await import('mongoose')).default.Types.ObjectId(stuck.id) }, { $set: { createdAt: new Date(Date.now() - 120000) } })
    sendImpl = async () => ({ message_id: 'mid.after-stop' })
    assert.equal((await retry(stuck.id)).status, 200)
    assert.equal((await settled(stuck.id, 'sent')).externalId, 'mid.after-stop')
  })

  test('follows the conversation access rules and validates the id', async () => {
    const failed = await failOnce()
    assert.equal((await retry(failed.id, fx.tokens.agentB)).status, 404, 'another agent\'s chat looks missing')
    assert.equal((await retry(failed.id, fx.tokens.publicUser)).status, 403)
    assert.equal((await api().post('/v1/conversations/retry-message').send({ messageId: failed.id })).status, 401)
    assert.equal((await retry('nope')).status, 400)
    assert.equal((await retry('64b7f0f0f0f0f0f0f0f0f0f0')).status, 404)
    assert.equal((await retry(failed.id, fx.tokens.admin)).status, 403, 'an admin never writes to customers, so cannot retry either')
    assert.equal((await retry(failed.id)).status, 200)
  })

  test('a reply that failed again can be retried again', async () => {
    const failed = await failOnce()
    sendImpl = async () => {
      throw new Error('still down')
    }
    await retry(failed.id)
    await settled(failed.id, 'failed')
    sendImpl = async () => ({ message_id: 'mid.finally' })
    assert.equal((await retry(failed.id)).status, 200)
    assert.equal((await settled(failed.id, 'sent')).externalId, 'mid.finally')
  })
})
