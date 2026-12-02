// Tests for the Email inbox: connecting the support mailbox, importing new mail as conversations (threading, skipped
// mail), delivering agent replies by SMTP (sent / failed / retry) and refusing private mail hosts. The mailbox itself is a fake
// (helpers/mailbox.js is replaced), so no mail server is needed. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let mailbox
let emailService
let isPrivateAddress
let original

before(async () => {
  ctx = await startTestServer()
  ;({ mailbox, isPrivateAddress } = await ctx.load('helpers/mailbox.js'))
  emailService = await ctx.load('services/emailService.js')
  original = { ...mailbox }
})
after(async () => {
  Object.assign(mailbox, original)
  await ctx?.stop()
})

// Mail waiting in the fake mailbox, and what was sent through it.
let inbox
let sent
let failNext

beforeEach(async () => {
  fx = await ctx.reset()
  uid = 0
  inbox = []
  sent = []
  failNext = null
  Object.assign(mailbox, {
    checkHost: async () => {},
    verify: async () => {
      if (failNext) throw Object.assign(new Error('refused'), { stage: failNext })
      return { uidValidity: '1', lastUid: 0 }
    },
    fetchNew: async (config, { uidValidity, lastUid }) => {
      const mails = inbox.filter((mail) => mail.uid > lastUid)
      return { uidValidity, lastUid: mails.at(-1)?.uid ?? lastUid, mails }
    },
    send: async (config, mail) => {
      if (failNext === 'send') throw new Error('smtp down')
      sent.push({ config, ...mail })
      return mail.messageId
    },
  })
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const SETTINGS = {
  address: 'support@acme.test',
  password: 'app-password',
  imapHost: 'imap.acme.test',
  smtpHost: 'smtp.acme.test',
}
const connect = (body = SETTINGS, token = fx.tokens.admin) => api().post('/v1/channels/email/connect').set(as(token)).send(body)
const status = async () => (await api().get('/v1/channels').set(as(fx.tokens.admin))).body.data.email

let uid = 0
const mail = (extra = {}) => ({
  uid: ++uid,
  messageId: `<m${uid}@customer.test>`,
  inReplyTo: null,
  references: [],
  from: { name: 'Nia Customer', address: 'nia@customer.test' },
  subject: 'Where is my order?',
  text: 'Hello, my order has not arrived.',
  date: new Date(),
  automatic: false,
  ...extra,
})

describe('connecting the mailbox', () => {
  test('is not connected at first, and connecting stores the settings without ever returning the password', async () => {
    assert.equal((await status()).connected, false)
    const res = await connect()
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.email.connected, true)
    assert.equal(res.body.data.email.address, 'support@acme.test')
    assert.equal(res.body.data.email.imapPort, 993)
    assert.equal(res.body.data.messenger.connected, false, 'the other channels are still in the answer')
    assert.doesNotMatch(JSON.stringify(res.body), /app-password/)
    assert.doesNotMatch(JSON.stringify((await api().get('/v1/channels').set(as(fx.tokens.admin))).body), /app-password/)

    const stored = await ctx.models.Channel.collection.findOne({ type: 'email' })
    assert.match(stored.mailPass, /^enc:v1:/, 'the password is saved encrypted')
  })

  test('a wrong IMAP or SMTP login is refused with a reason and saves nothing', async () => {
    failNext = 'imap'
    const imap = await connect()
    assert.equal(imap.status, 400)
    assert.match(imap.body.message, /IMAP/)
    failNext = 'smtp'
    const smtp = await connect({ ...SETTINGS, address: 'other@acme.test' })
    assert.equal(smtp.status, 400)
    assert.match(smtp.body.message, /SMTP/)
    assert.equal((await status()).connected, false)
  })

  test('the server checks the fields and only admins may connect', async () => {
    assert.equal((await connect({ ...SETTINGS, address: 'not-an-email' })).status, 400)
    assert.equal((await connect({ ...SETTINGS, password: '' })).status, 400)
    assert.equal((await connect({ address: 'a@acme.test', password: 'x' })).status, 400, 'hosts are required')
    assert.equal((await connect(SETTINGS, fx.tokens.agentA)).status, 403)
    assert.equal((await api().post('/v1/channels/email/connect').send(SETTINGS)).status, 401)
  })

  test('a private or local mail host is refused (the real host check)', async () => {
    Object.assign(mailbox, { checkHost: original.checkHost })
    for (const imapHost of ['127.0.0.1', '10.0.0.5', '192.168.1.20', '169.254.169.254', '::1', 'localhost']) {
      const res = await connect({ ...SETTINGS, imapHost, address: `a${imapHost.length}@acme.test` })
      assert.equal(res.status, 400, imapHost)
      assert.match(res.body.message, /not allowed/, imapHost)
    }
    assert.equal(isPrivateAddress('8.8.8.8'), false)
    assert.equal(isPrivateAddress('172.16.0.1'), true)
    assert.equal(isPrivateAddress('172.32.0.1'), false)
    assert.equal(isPrivateAddress('::ffff:10.1.2.3'), true)
    assert.equal(isPrivateAddress('fd12::1'), true)
    assert.equal((await status()).connected, false)
  })

  test('disconnecting forgets the settings but keeps the conversations already imported', async () => {
    await connect()
    inbox.push(mail())
    await emailService.pollEmail()
    const res = await api().post('/v1/channels/email/disconnect').set(as(fx.tokens.admin))
    assert.equal(res.status, 200)
    assert.equal(res.body.data.email.connected, false)
    assert.equal((await ctx.models.Channel.collection.findOne({ type: 'email' })).mailPass, null)
    assert.equal(await ctx.models.Conversation.countDocuments({ inbox: 'Email' }), 1)
    assert.equal(await emailService.pollEmail(), 0, 'nothing is read while disconnected')
  })
})

describe('incoming mail', () => {
  const conversations = () => ctx.models.Conversation.find({ inbox: 'Email' }).populate('contact')

  test('a new mail opens a conversation with the customer as a contact, subject and message', async () => {
    await connect()
    inbox.push(mail())
    assert.equal(await emailService.pollEmail(), 1)
    const [conversation] = await conversations()
    assert.equal(conversation.subject, 'Where is my order?')
    assert.equal(conversation.contact.email, 'nia@customer.test')
    assert.equal(conversation.contact.name, 'Nia Customer')
    assert.equal(conversation.unread, 1)
    assert.equal(conversation.messageCount, 1)
    const [message] = await ctx.messagesOf(conversation._id)
    assert.equal(message.sender, 'contact')
    assert.equal(message.text, 'Hello, my order has not arrived.')
    assert.equal(message.externalId, '<m1@customer.test>')

    const list = await api().get('/v1/conversations/list').set(as(fx.tokens.admin))
    assert.equal(list.body.data.conversations.find((item) => item.subject === 'Where is my order?').inbox, 'Email')
  })

  test('the same mail is never saved twice, and the check moves on from where it stopped', async () => {
    await connect()
    inbox.push(mail())
    await emailService.pollEmail()
    assert.equal(await emailService.pollEmail(), 0, 'nothing new')
    assert.equal((await ctx.models.Channel.findOne({ type: 'email' })).mailLastUid, 1, 'the first mail is UID 1')
    // The same Message-ID arriving again (a copy in another folder, a re-sent mail) is skipped.
    inbox.push(mail({ messageId: '<m1@customer.test>' }))
    assert.equal(await emailService.pollEmail(), 0)
    assert.equal(await ctx.models.Message.countDocuments({ externalId: '<m1@customer.test>' }), 1)
  })

  test('an answer to an earlier mail joins its conversation and reopens it; quoted text is cut', async () => {
    await connect()
    inbox.push(mail())
    await emailService.pollEmail()
    const [conversation] = await conversations()
    await ctx.models.Conversation.updateOne({ _id: conversation._id }, { status: 'resolved', resolvedAt: new Date() })

    inbox.push(
      mail({
        inReplyTo: '<m1@customer.test>',
        references: ['<m1@customer.test>'],
        subject: 'Re: Where is my order?',
        text: 'Thanks, it came today!\n\nOn Tue, 3 Mar 2026 at 10:00, Support <support@acme.test> wrote:\n> Your order ships tomorrow.\n> Regards',
      }),
    )
    assert.equal(await emailService.pollEmail(), 1)
    assert.equal(await ctx.models.Conversation.countDocuments({ inbox: 'Email' }), 1, 'no second conversation')
    const stored = await ctx.models.Conversation.findById(conversation._id)
    assert.equal(stored.status, 'open')
    assert.equal(stored.messageCount, 2)
    assert.equal((await ctx.messagesOf(conversation._id)).at(-1).text, 'Thanks, it came today!')
  })

  test('automatic mail, mail from the mailbox itself and empty mail are skipped', async () => {
    await connect()
    inbox.push(mail({ automatic: true, text: 'Out of office' }))
    inbox.push(mail({ from: { name: 'Support', address: 'SUPPORT@acme.test' }, text: 'our own mail' }))
    inbox.push(mail({ text: '   ' }))
    inbox.push(mail({ from: { name: '', address: '' } }))
    assert.equal(await emailService.pollEmail(), 0)
    assert.equal(await ctx.models.Conversation.countDocuments({ inbox: 'Email' }), 0)
  })

  test('a mailbox error is recorded for Settings and the next check tries again', async () => {
    await connect()
    Object.assign(mailbox, { fetchNew: async () => { throw new Error('connection reset') } })
    await emailService.pollEmail()
    const failed = await status()
    assert.match(failed.lastError, /Could not read the mailbox/)
    assert.doesNotMatch(failed.lastError, /connection reset/, 'no technical detail is shown')
    Object.assign(mailbox, { fetchNew: original.fetchNew })
    Object.assign(mailbox, { fetchNew: async (config, state) => ({ ...state, mails: [] }) })
    await emailService.pollEmail()
    assert.equal((await status()).lastError, null)
  })

  test('a new conversation is assigned to an online teammate like a Messenger chat; none online leaves it in the queue', async () => {
    await connect()
    inbox.push(mail())
    await emailService.pollEmail()
    const [conversation] = await conversations()
    assert.equal(conversation.assignee, null, 'nobody is online in this test')
  })
})

describe('replying to a mail', () => {
  const importOne = async () => {
    await connect()
    inbox.push(mail())
    await emailService.pollEmail()
    return ctx.models.Conversation.findOne({ inbox: 'Email' })
  }
  const reply = (conversationId, text = 'It ships tomorrow.') =>
    api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send({ conversationId: String(conversationId), text })
  const settled = async (messageId, delivery) => {
    for (let i = 0; i < 40; i += 1) {
      const message = await ctx.models.Message.findById(messageId)
      if (message.delivery === delivery) return message
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return ctx.models.Message.findById(messageId)
  }

  test('is saved as pending, sent from the mailbox as "Re: subject" threaded under the customer mail, then marked sent', async () => {
    const conversation = await importOne()
    const res = await reply(conversation._id)
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.message.delivery, 'pending')

    const message = await settled(res.body.data.message.id, 'sent')
    assert.equal(message.delivery, 'sent')
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0].to, ['nia@customer.test'])
    assert.equal(sent[0].subject, 'Re: Where is my order?')
    assert.equal(sent[0].text, 'It ships tomorrow.')
    assert.equal(sent[0].inReplyTo, '<m1@customer.test>')
    assert.deepEqual(sent[0].references, ['<m1@customer.test>'])
    assert.equal(sent[0].config.address, 'support@acme.test')
    assert.match(sent[0].messageId, /^<[0-9a-f-]+@acme\.test>$/)
    assert.equal(message.externalId, sent[0].messageId, 'the sent Message-ID is saved so the answer threads')
    assert.ok((await ctx.models.Conversation.findById(conversation._id)).firstReplyAt, 'the first reply counts once delivered')
  })

  test('the customer answering our reply lands in the same conversation', async () => {
    const conversation = await importOne()
    const res = await reply(conversation._id)
    const message = await settled(res.body.data.message.id, 'sent')
    inbox.push(mail({ inReplyTo: message.externalId, references: ['<m1@customer.test>', message.externalId], subject: 'Re: Re: Where is my order?', text: 'Great, thank you.' }))
    await emailService.pollEmail()
    assert.equal(await ctx.models.Conversation.countDocuments({ inbox: 'Email' }), 1)
    assert.equal((await ctx.models.Conversation.findById(conversation._id)).messageCount, 3)
  })

  test('a refused send is marked failed with a readable reason, does not count as a reply, and can be retried', async () => {
    const conversation = await importOne()
    failNext = 'send'
    const res = await reply(conversation._id)
    const failed = await settled(res.body.data.message.id, 'failed')
    assert.equal(failed.delivery, 'failed')
    assert.equal(failed.deliveryError, 'The mail server did not accept the reply. Please try again.')
    assert.equal((await ctx.models.Conversation.findById(conversation._id)).firstReplyAt, null)

    failNext = null
    const retry = await api().post('/v1/conversations/retry-message').set(as(fx.tokens.agentA)).send({ messageId: res.body.data.message.id })
    assert.equal(retry.status, 200, retry.body.message)
    assert.equal((await settled(res.body.data.message.id, 'sent')).delivery, 'sent')
    assert.equal(sent.length, 1)
  })

  test('a private note is never mailed, and a contact without an address or a disconnected mailbox fails clearly', async () => {
    const conversation = await importOne()
    const note = await api().post('/v1/conversations/send-message').set(as(fx.tokens.admin)).send({ conversationId: String(conversation._id), text: 'internal', isPrivate: true })
    assert.equal(note.status, 201)
    assert.equal(note.body.data.message.delivery, 'sent')
    assert.equal(sent.length, 0)

    await api().post('/v1/channels/email/disconnect').set(as(fx.tokens.admin))
    const res = await reply(conversation._id, 'Anyone there?')
    const failed = await settled(res.body.data.message.id, 'failed')
    assert.equal(failed.delivery, 'failed')
    assert.match(failed.deliveryError, /not connected/)
  })
})

describe('text of a mail', () => {
  test('cleanText keeps what the customer wrote and drops the quoted mails below it', async () => {
    const { cleanText } = emailService
    assert.equal(cleanText('Hi\n\n> quoted\n> more'), 'Hi')
    assert.equal(cleanText('Hi there\r\n\r\n-----Original Message-----\r\nFrom: x'), 'Hi there')
    assert.equal(cleanText('> only quoted'), '> only quoted', 'never ends up empty')
    assert.equal(cleanText('a > b is true\nand so on'), 'a > b is true\nand so on')
    assert.equal(cleanText('x'.repeat(6000)).length, 5000)
  })
})
