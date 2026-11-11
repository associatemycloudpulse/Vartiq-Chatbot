// Tests for rich incoming mail: safe HTML and the quoted part saved on the message, header details, attachments (kept, listed,
// downloaded with the right headers and only by people who may see the conversation), and Reply All / Forward on the way out.
// The mailbox is a fake (helpers/mailbox.js is replaced), like in emailChannel.test.js. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let mailbox
let emailService
let EmailAttachment
let original
let inbox
let sent
let uid = 0

before(async () => {
  ctx = await startTestServer()
  ;({ mailbox } = await ctx.load('helpers/mailbox.js'))
  emailService = await ctx.load('services/emailService.js')
  ;({ default: EmailAttachment } = await ctx.load('models/emailAttachment.model.js'))
  original = { ...mailbox }
})
after(async () => {
  Object.assign(mailbox, original)
  await ctx?.stop()
})

beforeEach(async () => {
  fx = await ctx.reset()
  await EmailAttachment.deleteMany({})
  uid = 0
  inbox = []
  sent = []
  Object.assign(mailbox, {
    checkHost: async () => {},
    verify: async () => ({ uidValidity: '1', lastUid: 0 }),
    fetchNew: async (config, { uidValidity, lastUid }) => {
      const mails = inbox.filter((mail) => mail.uid > lastUid)
      return { uidValidity, lastUid: mails.at(-1)?.uid ?? lastUid, mails }
    },
    send: async (config, mail) => {
      sent.push({ config, ...mail })
      return mail.messageId
    },
  })
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const SETTINGS = { address: 'support@acme.test', password: 'app-password', imapHost: 'imap.acme.test', smtpHost: 'smtp.acme.test' }
const png = Buffer.from('89504e470d0a1a0a', 'hex')

const rich = (extra = {}) => ({
  uid: ++uid,
  messageId: `<m${uid}@customer.test>`,
  inReplyTo: null,
  references: [],
  from: { name: 'Nia Customer', address: 'nia@customer.test' },
  subject: 'Where is my order?',
  text: 'Thanks, see attached.\n\n> old quoted line',
  html: '<p onclick="x()">Thanks, <b>see</b> attached.</p><script>alert(1)</script><img src="cid:logo@x"><img src="https://track.example/p.gif"><div class="gmail_quote"><blockquote>old quoted line</blockquote></div>',
  to: [{ name: '', address: 'support@acme.test' }, { name: 'Bo', address: 'bo@customer.test' }],
  cc: [{ name: '', address: 'cc@customer.test' }],
  bcc: [],
  truncated: false,
  attachments: [
    { filename: 'logo.png', contentType: 'image/png', size: png.length, cid: 'logo@x', inline: true, content: png },
    { filename: 'page.svg', contentType: 'image/svg+xml', size: 15, cid: null, inline: false, content: Buffer.from('<svg onload=1/>') },
    { filename: 'huge.zip', contentType: 'application/zip', size: 11 * 1024 * 1024, cid: null, inline: false, content: Buffer.alloc(8) },
  ],
  date: new Date(),
  automatic: false,
  ...extra,
})

const importRich = async (extra) => {
  await api().post('/v1/channels/email/connect').set(as(fx.tokens.admin)).send(SETTINGS)
  inbox.push(rich(extra))
  assert.equal(await emailService.pollEmail(), 1)
  const conversation = await ctx.models.Conversation.findOne({ inbox: 'Email' })
  const [message] = await ctx.messagesOf(conversation._id)
  return { conversation, message }
}

const download = (id, token = fx.tokens.admin, query = '') =>
  api()
    .get(`/v1/conversations/attachment?id=${id}${query}`)
    .set(as(token))
    .buffer(true)
    .parse((res, done) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => done(null, Buffer.concat(chunks)))
    })

describe('incoming rich mail', () => {
  test('stores safe HTML, the quoted part, the header details and the attachment list', async () => {
    const { conversation } = await importRich()
    const res = await api().get(`/v1/conversations/messages?conversationId=${conversation._id}`).set(as(fx.tokens.admin))
    const [shown] = res.body.data.messages
    assert.doesNotMatch(shown.html, /script|onclick|alert/)
    assert.match(shown.html, /<b>see<\/b>/)
    assert.match(shown.html, /data-remote-src="https:\/\/track\.example\/p\.gif"/)
    assert.doesNotMatch(shown.html, /\ssrc=/, 'nothing loads by itself')
    const logo = shown.attachments.find((file) => file.filename === 'logo.png')
    assert.match(shown.html, new RegExp(`data-attachment="${logo.id}"`))
    assert.match(shown.quotedHtml, /old quoted line/)
    assert.equal(shown.quotedText, '> old quoted line')
    assert.equal(shown.text, 'Thanks, see attached.')
    assert.deepEqual(shown.mail.to.map((entry) => entry.address), ['support@acme.test', 'bo@customer.test'])
    assert.deepEqual(shown.mail.cc.map((entry) => entry.address), ['cc@customer.test'])
    assert.equal(shown.mail.subject, 'Where is my order?')
    assert.equal(shown.mail.mailbox, 'support@acme.test')
    assert.equal(shown.attachments.length, 3)
    assert.equal(shown.attachments.find((file) => file.filename === 'huge.zip').skipped, true, 'a file over 10 MB is listed, not kept')
    assert.ok(shown.attachments.every((file) => !('data' in file)), 'file bytes are never in a thread')
    assert.equal(await EmailAttachment.countDocuments(), 2)
  })

  test('a mail cut off while downloading keeps no attachment bytes', async () => {
    await importRich({ truncated: true })
    assert.equal(await EmailAttachment.countDocuments(), 0)
  })

  test('a mail with only HTML or a file and no text is still shown', async () => {
    await importRich({ text: '', html: '<p>Only html</p>', attachments: [] })
    assert.equal((await ctx.models.Message.findOne({ externalId: '<m1@customer.test>' })).html, '<p>Only html</p>')
  })
})

describe('attachment download', () => {
  test('nosniff and a sandbox always; only pictures and PDF may be shown inline, everything else is a download', async () => {
    const { message } = await importRich()
    const logo = message.attachments.find((file) => file.filename === 'logo.png')
    const svg = message.attachments.find((file) => file.filename === 'page.svg')

    const picture = await download(logo._id, fx.tokens.admin, '&inline=true')
    assert.equal(picture.status, 200)
    assert.equal(picture.headers['content-type'], 'image/png')
    assert.match(picture.headers['content-disposition'], /^inline/)
    assert.equal(picture.headers['x-content-type-options'], 'nosniff')
    assert.match(picture.headers['content-security-policy'], /sandbox/)
    assert.deepEqual(picture.body, png)

    const script = await download(svg._id, fx.tokens.admin, '&inline=true')
    assert.equal(script.headers['content-type'], 'application/octet-stream', 'SVG is never served as itself')
    assert.match(script.headers['content-disposition'], /^attachment; filename\*=UTF-8''page\.svg/)
  })

  test('only someone who may see the conversation can download; others get 404, no login 401, a bad id 400', async () => {
    const { conversation, message } = await importRich()
    await ctx.models.Conversation.updateOne({ _id: conversation._id }, { assignee: fx.users.agentA._id, assigneeName: fx.users.agentA.name })
    const id = message.attachments[0]._id
    assert.equal((await download(id, fx.tokens.agentA)).status, 200)
    assert.equal((await download(id, fx.tokens.agentB)).status, 404)
    assert.equal((await api().get(`/v1/conversations/attachment?id=${id}`)).status, 401)
    assert.equal((await download('nope', fx.tokens.admin)).status, 400)
  })
})

describe('Reply All and Forward', () => {
  const send = (body) => api().post('/v1/conversations/send-message').set(as(fx.tokens.agentA)).send(body)
  const sentAfter = async (res) => {
    assert.equal(res.status, 201, res.body.message)
    for (let i = 0; i < 40 && !sent.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 50))
    return sent.at(-1)
  }
  const open = async () => {
    const found = await importRich()
    await ctx.models.Conversation.updateOne({ _id: found.conversation._id }, { assignee: fx.users.agentA._id, assigneeName: fx.users.agentA.name })
    return found
  }

  test('Reply All goes to the chosen people with CC and BCC, never to the mailbox itself, without duplicates', async () => {
    const { conversation } = await open()
    const res = await send({
      conversationId: String(conversation._id),
      text: 'Thanks all',
      email: { mode: 'replyAll', to: ['nia@customer.test', 'support@acme.test', 'NIA@customer.test'], cc: ['bo@customer.test', 'nia@customer.test'], bcc: ['boss@acme.test'] },
    })
    const mailSent = await sentAfter(res)
    assert.deepEqual(mailSent.to, ['nia@customer.test'])
    assert.deepEqual(mailSent.cc, ['bo@customer.test'])
    assert.deepEqual(mailSent.bcc, ['boss@acme.test'])
    assert.equal(mailSent.subject, 'Re: Where is my order?')
    assert.equal(mailSent.inReplyTo, '<m1@customer.test>')
  })

  test("Forward sends the customer's mail and its files to the chosen people as \"Fwd:\", not threaded", async () => {
    const { conversation, message } = await open()
    const res = await send({ conversationId: String(conversation._id), text: 'FYI', email: { mode: 'forward', to: ['colleague@acme.test'], forwardOf: String(message._id) } })
    const mailSent = await sentAfter(res)
    assert.deepEqual(mailSent.to, ['colleague@acme.test'])
    assert.equal(mailSent.subject, 'Fwd: Where is my order?')
    assert.match(mailSent.text, /^FYI\n\n-+ Forwarded message -+\nFrom: Nia Customer <nia@customer\.test>\nSubject: Where is my order\?\n\nThanks, see attached\.$/)
    assert.deepEqual(mailSent.attachments.map((file) => file.filename), ['page.svg'], 'inline pictures and files that were not kept are not forwarded')
    assert.equal(mailSent.inReplyTo, undefined)
  })

  test('a forward needs a recipient and a customer message of this conversation, and addresses must be valid', async () => {
    const { conversation, message } = await open()
    const id = String(conversation._id)
    assert.equal((await send({ conversationId: id, text: 'x', email: { mode: 'forward', to: [], forwardOf: String(message._id) } })).status, 400)
    assert.equal((await send({ conversationId: id, text: 'x', email: { mode: 'forward', to: ['a@b.co'] } })).status, 400)
    assert.equal((await send({ conversationId: id, text: 'x', email: { mode: 'forward', to: ['a@b.co'], forwardOf: String(conversation._id) } })).status, 400)
    assert.equal((await send({ conversationId: id, text: 'x', email: { mode: 'reply', to: ['not-an-email'] } })).status, 400)
    assert.equal(sent.length, 0)
  })
})
