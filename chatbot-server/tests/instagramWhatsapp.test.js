// Tests for the Instagram and WhatsApp inboxes: Meta's webhook handshake and signed deliveries become conversations (with
// the customer's contact, the ad they came from and no duplicates), agent replies go out through the right channel and end
// 'sent' or 'failed', and Settings → Inboxes connects and disconnects each channel. Meta is replaced by stubs on
// helpers/messenger.js, helpers/instagram.js and helpers/whatsapp.js, so no network is used. Run with `npm test`.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

const SECRET = 'test-app-secret'

let ctx
let fx
let Channel
let messenger
let instagram
let whatsapp

before(async () => {
  ctx = await startTestServer()
  ;({ default: Channel } = await ctx.load('models/channel.model.js'))
  ;({ default: messenger } = await ctx.load('helpers/messenger.js'))
  ;({ default: instagram } = await ctx.load('helpers/instagram.js'))
  ;({ default: whatsapp } = await ctx.load('helpers/whatsapp.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  // Nobody asks Meta for a profile name in these tests.
  instagram.getProfileName = async () => '@asha'
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })

/** Posts `body` to a webhook the way Meta does: raw JSON signed with the app secret (or the given signature). */
const deliver = (channel, body, signature) => {
  const raw = JSON.stringify(body)
  const signed = signature ?? `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`
  return api().post(`/v1/webhooks/${channel}`).set('Content-Type', 'application/json').set('X-Hub-Signature-256', signed).send(raw)
}

/** Waits (up to 2 s) until the saved message reaches `delivery`; the background send takes a moment. */
const settled = async (id, delivery) => {
  for (let tries = 0; tries < 40; tries += 1) {
    const message = await ctx.models.Message.findById(id)
    if (message.delivery === delivery) return message
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(`message never became ${delivery}`)
}

describe('Instagram webhook', () => {
  const event = (mid, text, extra = {}) => ({
    object: 'instagram',
    entry: [{ id: 'IG1', messaging: [{ sender: { id: 'IGSID1' }, timestamp: Date.now(), message: { mid, text }, ...extra }] }],
  })

  beforeEach(async () => {
    await Channel.create({ type: 'instagram', verifyToken: 'vt', instagramId: 'IG1', pageId: 'PAGE1', appSecret: SECRET, pageAccessToken: 'token' })
  })

  test('answers Meta\'s check with the challenge only for the right verify token', async () => {
    const ok = await api().get('/v1/webhooks/instagram').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'vt', 'hub.challenge': '777' })
    assert.equal(ok.status, 200)
    assert.equal(ok.text, '777')
    const bad = await api().get('/v1/webhooks/instagram').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'nope', 'hub.challenge': '777' })
    assert.equal(bad.status, 403)
  })

  test('a customer message creates the contact and an Instagram conversation with the message and the ad', async () => {
    const referral = { source: 'ADS', ad_id: '55', ads_context_data: { ad_title: 'Spring sale' } }
    const res = await deliver('instagram', event('mid.1', 'Is this in stock?', { referral }))
    assert.equal(res.status, 200)

    const contact = await ctx.models.Contact.findOne({ instagramId: 'IGSID1' })
    assert.equal(contact.name, '@asha')
    const conversation = await ctx.models.Conversation.findOne({ inbox: 'Instagram' })
    assert.equal(String(conversation.contact), String(contact._id))
    assert.equal(conversation.unread, 1)
    assert.equal(conversation.adReferral.adId, '55')
    assert.equal(conversation.adReferral.adTitle, 'Spring sale')
    assert.deepEqual((await ctx.messagesOf(conversation._id)).map((message) => [message.text, message.externalId]), [['Is this in stock?', 'mid.1']])
  })

  test('a retried delivery is not saved twice and a new message joins the same conversation', async () => {
    await deliver('instagram', event('mid.1', 'Hello'))
    await deliver('instagram', event('mid.1', 'Hello'))
    await deliver('instagram', event('mid.2', 'Anyone there?'))
    const conversations = await ctx.models.Conversation.find({ inbox: 'Instagram' })
    assert.equal(conversations.length, 1)
    assert.equal(conversations[0].messageCount, 2)
    assert.equal(await ctx.models.Contact.countDocuments({ instagramId: 'IGSID1' }), 1)
  })

  test('an unsigned or wrongly signed delivery is refused and saves nothing', async () => {
    assert.notEqual((await api().post('/v1/webhooks/instagram').send(event('mid.9', 'spoof'))).status, 200)
    assert.equal((await deliver('instagram', event('mid.9', 'spoof'), 'sha256=00')).status, 401)
    assert.equal(await ctx.models.Message.countDocuments({ externalId: 'mid.9' }), 0)
  })
})

describe('WhatsApp webhook', () => {
  const event = (id, text, extra = {}) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA1',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: 'PN1' },
              contacts: [{ wa_id: '919876543210', profile: { name: 'Asha Verma' } }],
              messages: [{ from: '919876543210', id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text }, ...extra }],
            },
          },
        ],
      },
    ],
  })

  beforeEach(async () => {
    await Channel.create({ type: 'whatsapp', verifyToken: 'vt', phoneNumberId: 'PN1', wabaId: 'WABA1', appSecret: SECRET, pageAccessToken: 'token' })
  })

  test('a customer message creates a contact with their name and number and a WhatsApp conversation', async () => {
    const res = await deliver('whatsapp', event('wamid.1', 'Hi, is the offer on?'))
    assert.equal(res.status, 200)

    const contact = await ctx.models.Contact.findOne({ whatsappId: '919876543210' })
    assert.equal(contact.name, 'Asha Verma')
    assert.equal(contact.phone, '+919876543210')
    const conversation = await ctx.models.Conversation.findOne({ inbox: 'WhatsApp' })
    assert.equal(conversation.lastMessage.text, 'Hi, is the offer on?')
    assert.equal(conversation.unread, 1)
  })

  test('keeps the Click-to-WhatsApp ad on the conversation, and a retry is not saved twice', async () => {
    const referral = { source_type: 'ad', source_id: '99', headline: 'Diwali offer', ctwa_clid: 'abc' }
    await deliver('whatsapp', event('wamid.1', 'Hello', { referral }))
    await deliver('whatsapp', event('wamid.1', 'Hello', { referral }))
    const conversations = await ctx.models.Conversation.find({ inbox: 'WhatsApp' })
    assert.equal(conversations.length, 1)
    assert.equal(conversations[0].messageCount, 1)
    assert.equal(conversations[0].adReferral.adId, '99')
    assert.equal(conversations[0].adReferral.adTitle, 'Diwali offer')
  })

  test('status updates and deliveries for another number save nothing', async () => {
    const statusOnly = { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'PN1' }, statuses: [{ id: 'w', status: 'read' }] } }] }] }
    assert.equal((await deliver('whatsapp', statusOnly)).status, 200)
    const other = event('wamid.5', 'x')
    other.entry[0].changes[0].value.metadata.phone_number_id = 'SOMEONE-ELSE'
    assert.equal((await deliver('whatsapp', other)).status, 200)
    assert.equal(await ctx.models.Conversation.countDocuments({ inbox: 'WhatsApp' }), 0)
  })

  test('an unsigned delivery is refused', async () => {
    assert.equal((await deliver('whatsapp', event('wamid.9', 'spoof'), 'sha256=00')).status, 401)
    assert.equal(await ctx.models.Message.countDocuments({ externalId: 'wamid.9' }), 0)
  })
})

describe('replying through Instagram and WhatsApp', () => {
  let sends
  let chats

  beforeEach(async () => {
    sends = []
    instagram.sendText = async (...args) => {
      sends.push(['instagram', ...args])
      return { message_id: 'mid.out' }
    }
    whatsapp.sendText = async (...args) => {
      sends.push(['whatsapp', ...args])
      return 'wamid.out'
    }
    await Channel.create({ type: 'instagram', verifyToken: 'v1', instagramId: 'IG1', pageId: 'P', appSecret: SECRET, pageAccessToken: 'igtoken' })
    await Channel.create({ type: 'whatsapp', verifyToken: 'v2', phoneNumberId: 'PN1', wabaId: 'W', appSecret: SECRET, pageAccessToken: 'watoken' })

    const make = async (inbox, contactFields) => {
      const contact = await ctx.models.Contact.create({ name: `${inbox} customer`, ...contactFields })
      const conversation = await ctx.models.Conversation.create({ contact: contact._id, inbox, assignee: fx.users.agentA._id, assigneeName: 'Agent A' })
      await ctx.seedMessage(conversation.id, { sender: 'contact', text: 'Hi' })
      return conversation.id
    }
    chats = { Instagram: await make('Instagram', { instagramId: 'IGSID1' }), WhatsApp: await make('WhatsApp', { whatsappId: '919876543210' }) }
  })

  const send = (inbox, text) =>
    api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: chats[inbox], text })

  test('an Instagram reply is saved as pending, sent with the Page token and marked sent', async () => {
    const res = await send('Instagram', 'Yes, 5 left!')
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.message.delivery, 'pending')
    const sent = await settled(res.body.data.message.id, 'sent')
    assert.equal(sent.externalId, 'mid.out')
    assert.deepEqual(sends, [['instagram', 'IGSID1', 'Yes, 5 left!', 'igtoken']])
  })

  test('a WhatsApp reply goes to the customer\'s number from the connected phone number', async () => {
    const res = await send('WhatsApp', 'Your order shipped')
    assert.equal(res.status, 201, res.body.message)
    const sent = await settled(res.body.data.message.id, 'sent')
    assert.equal(sent.externalId, 'wamid.out')
    assert.deepEqual(sends, [['whatsapp', 'PN1', '919876543210', 'Your order shipped', 'watoken']])
  })

  test('a refused WhatsApp reply stays in the thread as failed with the 24-hour reason', async () => {
    whatsapp.sendText = async () => {
      throw Object.assign(new Error('re-engagement'), { code: 131047 })
    }
    const res = await send('WhatsApp', 'Late reply')
    assert.equal(res.status, 201)
    const failed = await settled(res.body.data.message.id, 'failed')
    assert.match(failed.deliveryError, /24 hours/)
    const conversation = await ctx.models.Conversation.findById(chats.WhatsApp)
    assert.equal(conversation.firstReplyAt, null, 'an undelivered reply is not the first reply')
  })

  /** Posts a WhatsApp status report (what Meta sends when a reply reaches, or is read on, the customer's phone). */
  const receipt = (mid, status, extra = {}, signature) =>
    deliver(
      'whatsapp',
      {
        object: 'whatsapp_business_account',
        entry: [{ id: 'W', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'PN1' }, statuses: [{ id: mid, status, ...extra }] } }] }],
      },
      signature,
    )
  const deliveryOf = async (id) => (await ctx.models.Message.findById(id)).delivery

  test('WhatsApp delivered and read reports move the reply forward, and never backward', async () => {
    const res = await send('WhatsApp', 'Your order shipped')
    const id = res.body.data.message.id
    await settled(id, 'sent')

    assert.equal((await receipt('wamid.out', 'sent')).status, 200)
    assert.equal(await deliveryOf(id), 'sent')
    assert.equal((await receipt('wamid.out', 'delivered')).status, 200)
    assert.equal(await deliveryOf(id), 'delivered')
    assert.equal((await receipt('wamid.out', 'read')).status, 200)
    assert.equal(await deliveryOf(id), 'read')
    // A late delivered report, or Meta retrying the read one, changes nothing (checked after each, so one cannot hide the other).
    await receipt('wamid.out', 'delivered')
    assert.equal(await deliveryOf(id), 'read', 'a late delivered report does not undo read')
    await receipt('wamid.out', 'read')
    assert.equal(await deliveryOf(id), 'read')
  })

  test('a read report that arrives without a delivered one still counts', async () => {
    const res = await send('WhatsApp', 'Hello')
    await settled(res.body.data.message.id, 'sent')
    await receipt('wamid.out', 'read')
    assert.equal(await deliveryOf(res.body.data.message.id), 'read')
  })

  test('a failed report marks the reply failed with the reason, and the agent can retry it', async () => {
    const res = await send('WhatsApp', 'Hello')
    const id = res.body.data.message.id
    await settled(id, 'sent')
    await receipt('wamid.out', 'failed', { errors: [{ code: 131026, title: 'Message undeliverable' }] })
    const failed = await ctx.models.Message.findById(id)
    assert.equal(failed.delivery, 'failed')
    assert.match(failed.deliveryError, /could not deliver this message.*Message undeliverable/)

    whatsapp.sendText = async () => 'wamid.second'
    const retry = await api().post('/v1/conversations/retry-message').set(as(fx.tokens.agentA)).send({ messageId: id })
    assert.equal(retry.status, 200, retry.body.message)
    assert.equal((await settled(id, 'sent')).externalId, 'wamid.second')
  })

  test('a report for an unknown message or for a customer message changes nothing and is still answered 200', async () => {
    const res = await send('WhatsApp', 'Hello')
    const id = res.body.data.message.id
    await settled(id, 'sent')
    assert.equal((await receipt('wamid.unknown', 'read')).status, 200)
    const customer = await ctx.models.Message.findOne({ conversation: chats.WhatsApp, sender: 'contact' })
    await ctx.models.Message.updateOne({ _id: customer._id }, { externalId: 'wamid.customer' })
    assert.equal((await receipt('wamid.customer', 'read')).status, 200)
    assert.equal((await ctx.models.Message.findById(customer._id)).delivery, 'sent', 'a customer message has no ticks')
    assert.equal(await deliveryOf(id), 'sent')
  })

  test('an unsigned status report is refused and changes nothing', async () => {
    const res = await send('WhatsApp', 'Hello')
    const id = res.body.data.message.id
    await settled(id, 'sent')
    assert.equal((await receipt('wamid.out', 'read', {}, 'sha256=00')).status, 401)
    assert.equal(await deliveryOf(id), 'sent')
  })

  test('a reply while the channel is disconnected fails with a readable reason', async () => {
    await Channel.updateOne({ type: 'instagram' }, { instagramId: null })
    const res = await send('Instagram', 'Hello?')
    const failed = await settled(res.body.data.message.id, 'failed')
    assert.match(failed.deliveryError, /not connected/)
    assert.equal(sends.length, 0)
  })
})

describe('Settings → Inboxes', () => {
  beforeEach(() => {
    messenger.getPage = async () => ({ id: 'PAGE1', name: 'Vartiq Store' })
    messenger.subscribePage = async () => ({ success: true })
    instagram.getLinkedAccount = async () => ({ id: 'IG1', username: 'vartiq.store' })
    whatsapp.getPhoneNumber = async () => ({ display_phone_number: '+91 98765 43210', verified_name: 'Vartiq' })
    whatsapp.subscribeAccount = async () => ({ success: true })
  })

  const post = (path, body, token = fx.tokens.admin) => api().post(`/v1/channels/${path}`).set(as(token)).send(body)

  test('connects Instagram through its Page, shows the account and never returns secrets', async () => {
    const res = await post('instagram/connect', { pageAccessToken: 'igtok', appSecret: 'sec' })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.instagram.connected, true)
    assert.equal(res.body.data.instagram.username, 'vartiq.store')
    assert.doesNotMatch(JSON.stringify(res.body), /igtok|sec"/)
    const stored = await Channel.findOne({ type: 'instagram' }).select('+pageAccessToken +appSecret')
    assert.equal(stored.pageAccessToken, 'igtok')
    assert.notEqual(stored.get('pageAccessToken', null, { getters: false }), 'igtok', 'saved encrypted')
  })

  test('refuses a Page that has no linked Instagram account', async () => {
    instagram.getLinkedAccount = async () => null
    // A different body from the other tests: an identical one would hit the duplicate-submit guard (409) for a second.
    const res = await post('instagram/connect', { pageAccessToken: 'page-without-instagram', appSecret: 'sec' })
    assert.equal(res.status, 400)
    // The channel document is only created on a successful connect, so there may be none at all.
    assert.equal((await Channel.findOne({ type: 'instagram' }))?.instagramId ?? null, null)
  })

  test('connects and disconnects a WhatsApp number', async () => {
    const connected = await post('whatsapp/connect', { accessToken: 'watok', appSecret: 'sec', phoneNumberId: '1090000000000000', wabaId: '1080000000000000' })
    assert.equal(connected.status, 200, connected.body.message)
    assert.equal(connected.body.data.whatsapp.connected, true)
    assert.equal(connected.body.data.whatsapp.displayPhone, '+91 98765 43210')

    const gone = await post('whatsapp/disconnect', {})
    assert.equal(gone.status, 200)
    assert.equal(gone.body.data.whatsapp.connected, false)
  })

  test('refuses ids that are not digits and agents who are not admins', async () => {
    const bad = await post('whatsapp/connect', { accessToken: 'watok', appSecret: 'sec', phoneNumberId: 'abc', wabaId: '1' })
    assert.equal(bad.status, 400)
    const agent = await post('instagram/connect', { pageAccessToken: 'agent-token', appSecret: 'sec' }, fx.tokens.agentA)
    assert.equal(agent.status, 403)
  })
})
