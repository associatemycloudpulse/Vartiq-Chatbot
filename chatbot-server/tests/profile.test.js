// Tests for "My profile" (admin and agent): own details, picture, reply signature, notification-sound preferences and
// the password change; plus the signature that is added to public replies (and only to those). Meta is replaced by a
// stub on helpers/messenger.js, so no network is used. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let messenger
let sendCalls

before(async () => {
  ctx = await startTestServer()
  ;({ default: messenger } = await ctx.load('helpers/messenger.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  sendCalls = []
  messenger.sendText = async (...args) => {
    sendCalls.push(args)
    return { message_id: `mid.${sendCalls.length}` }
  }
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const OLD = 'Test@12345'
const NEW = 'Brand#New789'

// Smallest byte sequences that carry each image signature.
const dataUrl = (type, bytes) => `data:image/${type};base64,${Buffer.from(bytes).toString('base64')}`
const PNG = dataUrl('png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG = dataUrl('jpeg', [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const WEBP = dataUrl('webp', [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])
const PREFS = { messageSignature: 'Thanks,\nAgent A', signatureEnabled: true, notificationSound: { enabled: true, tone: 'bell', when: 'all' } }

const both = [
  ['admin', () => fx.tokens.admin],
  ['agent', () => fx.tokens.agentA],
]

describe('own profile', () => {
  for (const [name, token] of both) {
    test(`${name} can read and update their own name and email`, async () => {
      const got = await api().get('/v1/profile').set(as(token()))
      assert.equal(got.status, 200, got.body.message)
      assert.deepEqual(got.body.data.notificationSound, { enabled: true, tone: 'ding', when: 'mine-and-unassigned' })
      assert.equal(got.body.data.avatar, '')
      assert.equal(got.body.data.signatureEnabled, false)

      const put = await api().put('/v1/profile/update').set(as(token())).send({ name: 'New Name', email: `new-${name}@test.io` })
      assert.equal(put.status, 200, put.body.message)
      assert.equal(put.body.data.name, 'New Name')
      assert.equal(put.body.data.email, `new-${name}@test.io`)
    })
  }

  test('signed-out requests get 401 and a public "user" account gets 403', async () => {
    for (const path of ['/v1/profile']) {
      assert.equal((await api().get(path)).status, 401)
      assert.equal((await api().get(path).set(as(fx.tokens.publicUser))).status, 403)
    }
    assert.equal((await api().put('/v1/profile/preferences').send(PREFS)).status, 401)
    assert.equal((await api().put('/v1/profile/preferences').set(as(fx.tokens.publicUser)).send(PREFS)).status, 403)
    assert.equal((await api().put('/v1/profile/avatar').set(as(fx.tokens.publicUser)).send({ avatar: '' })).status, 403)
  })

  test('an agent cannot change their role, status or workspace; an admin can change the workspace', async () => {
    const agent = await api()
      .put('/v1/profile/update')
      .set(as(fx.tokens.agentA))
      .send({ name: 'Agent A', email: 'a@test.io', workspace: 'Hijacked', role: 'admin', status: 'inactive' })
    assert.equal(agent.status, 200, agent.body.message)
    const saved = await ctx.models.User.findById(fx.users.agentA.id)
    assert.equal(saved.role, 'agent')
    assert.equal(saved.status, 'active')
    assert.notEqual(saved.workspace, 'Hijacked', 'the workspace value is ignored for an agent')

    const admin = await api().put('/v1/profile/update').set(as(fx.tokens.admin)).send({ name: 'Admin', email: 'admin@test.io', workspace: 'Acme' })
    assert.equal(admin.body.data.workspace, 'Acme')
  })

  test('saves a valid international phone, keeps it when left out, and refuses a bad one', async () => {
    const ok = await api().put('/v1/profile/update').set(as(fx.tokens.agentA)).send({ name: 'Agent A', email: 'a-phone@test.io', phone: '+919876543210' })
    assert.equal(ok.status, 200, ok.body.message)
    assert.equal(ok.body.data.phone, '+919876543210')
    const kept = await api().put('/v1/profile/update').set(as(fx.tokens.agentA)).send({ name: 'Agent A2', email: 'a-phone@test.io' })
    assert.equal(kept.body.data.phone, '+919876543210')
    const bad = await api().put('/v1/profile/update').set(as(fx.tokens.agentA)).send({ name: 'Agent A', email: 'a-phone@test.io', phone: '+91123' })
    assert.equal(bad.status, 400)
    const cleared = await api().put('/v1/profile/update').set(as(fx.tokens.agentA)).send({ name: 'Agent A', email: 'a-phone@test.io', phone: '' })
    assert.equal(cleared.body.data.phone, '')
  })

  test('an email already used by someone else is refused', async () => {
    const res = await api().put('/v1/profile/update').set(as(fx.tokens.agentA)).send({ name: 'Agent A', email: 'b@test.io' })
    assert.equal(res.status, 409)
  })
})

describe('PUT /profile/preferences', () => {
  for (const [name, token] of both) {
    test(`${name}: a valid save comes back in the session`, async () => {
      const res = await api().put('/v1/profile/preferences').set(as(token())).send(PREFS)
      assert.equal(res.status, 200, res.body.message)
      assert.equal(res.body.data.messageSignature, 'Thanks,\nAgent A')
      assert.equal(res.body.data.signatureEnabled, true)
      assert.deepEqual(res.body.data.notificationSound, PREFS.notificationSound)
      assert.equal((await api().get('/v1/profile').set(as(token()))).body.data.notificationSound.tone, 'bell')
    })
  }

  test('an unknown tone or "play for" value, a missing field and a signature over 500 characters are refused', async () => {
    const put = (body) => api().put('/v1/profile/preferences').set(as(fx.tokens.agentA)).send(body)
    assert.equal((await put({ ...PREFS, notificationSound: { ...PREFS.notificationSound, tone: 'siren' } })).status, 400)
    assert.equal((await put({ ...PREFS, notificationSound: { ...PREFS.notificationSound, when: 'nobody' } })).status, 400)
    assert.equal((await put({ messageSignature: 'x', notificationSound: PREFS.notificationSound })).status, 400, 'signatureEnabled is required')
    assert.equal((await put({ ...PREFS, messageSignature: 'x'.repeat(501) })).status, 400)
    assert.equal((await put({ ...PREFS, messageSignature: 'x'.repeat(500) })).status, 200)
  })

  test('control characters are stripped from the signature and extra fields are not saved', async () => {
    const res = await api()
      .put('/v1/profile/preferences')
      .set(as(fx.tokens.agentA))
      .send({ ...PREFS, messageSignature: 'Hi\u0000 there\u0007\r\nBye', role: 'admin' })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.messageSignature, 'Hi there\nBye')
    assert.equal((await ctx.models.User.findById(fx.users.agentA.id)).role, 'agent')
  })
})

describe('PUT /profile/avatar', () => {
  const put = (avatar, token = fx.tokens.agentA) => api().put('/v1/profile/avatar').set(as(token)).send({ avatar })

  test('PNG, JPEG and WebP data URLs are saved, and an empty string removes the picture', async () => {
    for (const image of [PNG, JPEG, WEBP]) {
      const res = await put(image)
      assert.equal(res.status, 200, res.body.message)
      assert.equal(res.body.data.avatar, image)
    }
    const removed = await put('')
    assert.equal(removed.status, 200)
    assert.equal(removed.body.data.avatar, '')
  })

  test('SVG, other data, a wrong file signature and a picture over 70,000 characters are refused', async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`
    assert.equal((await put(svg)).status, 400)
    assert.equal((await put('https://example.com/me.png')).status, 400)
    assert.equal((await put('data:text/html;base64,PGgxPjwvaDE+')).status, 400)
    assert.equal((await put(dataUrl('png', Buffer.from('not really a png')))).status, 400, 'bytes do not match the claimed type')
    const huge = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')}${'A'.repeat(70000)}`
    assert.equal((await put(huge)).status, 400)
    assert.equal((await ctx.models.User.findById(fx.users.agentA.id)).avatar, '')
  })

  test('works for an admin too', async () => {
    assert.equal((await put(PNG, fx.tokens.admin)).status, 200)
  })
})

describe('POST /profile/change-password (agent)', () => {
  test('an agent can change the password; the old token stops working and the new one works', async () => {
    const jwt = (await import('jsonwebtoken')).default
    const oldToken = jwt.sign({ id: fx.users.agentA.id, iat: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { expiresIn: '7d' })
    const res = await api().post('/v1/profile/change-password').set(as(oldToken)).send({ currentPassword: OLD, newPassword: NEW, confirmPassword: NEW })
    assert.equal(res.status, 200, res.body.message)
    assert.equal((await api().get('/v1/profile').set(as(oldToken))).status, 401)
    assert.equal((await api().get('/v1/profile').set(as(ctx.sessionToken(res)))).status, 200)
  })

  test('a wrong current, identical, weak or mismatching password is refused', async () => {
    const change = (body) => api().post('/v1/profile/change-password').set(as(fx.tokens.agentA)).send(body)
    assert.equal((await change({ currentPassword: 'Nope@12345', newPassword: NEW, confirmPassword: NEW })).status, 400)
    assert.equal((await change({ currentPassword: OLD, newPassword: OLD, confirmPassword: OLD })).status, 400)
    assert.equal((await change({ currentPassword: OLD, newPassword: 'weak', confirmPassword: 'weak' })).status, 400)
    assert.equal((await change({ currentPassword: OLD, newPassword: NEW, confirmPassword: 'Different#1' })).status, 400)
  })
})

describe('reply signature', () => {
  let messengerChat
  beforeEach(async () => {
    const { default: Channel } = await ctx.load('models/channel.model.js')
    await Channel.deleteMany({})
    await Channel.create({ type: 'messenger', verifyToken: 'v', pageId: 'PAGE1', appSecret: 's', pageAccessToken: 'token' })
    const contact = await ctx.models.Contact.create({ name: 'Fb User', messengerId: 'PSID1' })
    const conversation = await ctx.models.Conversation.create({ contact: contact._id, inbox: 'Messenger', assignee: fx.users.agentA._id, assigneeName: 'Agent A' })
    await ctx.seedMessage(conversation.id, { sender: 'contact', text: 'Hi, is this in stock?' })
    messengerChat = conversation.id
  })

  const savePrefs = (body = PREFS) => api().put('/v1/profile/preferences').set(as(fx.tokens.agentA)).send(body)
  const send = (text, extra = {}) => api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: messengerChat, text, ...extra })
  // Waits until `count` sends reached the stubbed Meta API and their delivery state is saved (the send is in the background).
  const waitForSend = async (count = 1) => {
    for (let tries = 0; tries < 40 && sendCalls.length < count; tries += 1) await new Promise((resolve) => setTimeout(resolve, 25))
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  test('is added under a public reply, and the text sent to Messenger equals the saved text', async () => {
    await savePrefs()
    const res = await send('Yes, 5 left!')
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.message.text, 'Yes, 5 left!\n\nThanks,\nAgent A')
    await waitForSend()
    assert.equal(sendCalls[0][1], res.body.data.message.text)
    assert.equal((await ctx.models.Message.findById(res.body.data.message.id)).text, res.body.data.message.text)
    assert.equal((await ctx.models.Conversation.findById(messengerChat)).lastPublicMessage.text, res.body.data.message.text)
  })

  test('is not added to a private note', async () => {
    await savePrefs()
    const res = await send('Check stock first', { isPrivate: true })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.message.text, 'Check stock first')
    assert.equal(sendCalls.length, 0)
  })

  test('is not added when it is switched off or empty', async () => {
    await savePrefs({ ...PREFS, signatureEnabled: false })
    assert.equal((await send('Plain reply')).body.data.message.text, 'Plain reply')
    await savePrefs({ ...PREFS, messageSignature: '' })
    assert.equal((await send('Still plain')).body.data.message.text, 'Still plain')
    await waitForSend(2)
    assert.deepEqual(sendCalls.map((call) => call[1]), ['Plain reply', 'Still plain'])
  })

  test('a reply that no longer fits with the signature is rejected and nothing is saved or sent', async () => {
    await savePrefs({ ...PREFS, messageSignature: 'S'.repeat(500) })
    const before = await ctx.models.Message.countDocuments({ conversation: messengerChat })
    const res = await send('x'.repeat(3600))
    assert.equal(res.status, 400)
    assert.equal(res.body.message, 'This reply plus your signature is too long. Shorten the reply or your signature.')
    assert.equal(await ctx.models.Message.countDocuments({ conversation: messengerChat }), before)
    assert.equal(sendCalls.length, 0)
  })

  test('the signature of one agent is never used for another agent', async () => {
    await savePrefs()
    await ctx.models.Conversation.updateOne({ _id: messengerChat }, { assignee: fx.users.agentB._id, assigneeName: 'Agent B' })
    const res = await api().post('/v1/conversations/send-message').set(as(fx.tokens.agentB)).send({ conversationId: messengerChat, text: 'From agent B' })
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.message.text, 'From agent B')
    await waitForSend()
    assert.equal(sendCalls[0][1], 'From agent B')
  })
})
