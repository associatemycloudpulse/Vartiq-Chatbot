// Tests for sending email over HTTPS (Brevo API) so it works where SMTP ports are blocked (Render free plan): the request is built
// correctly, an error from the provider surfaces without leaking the key, and a mailbox reply falls back to the API when SMTP
// cannot connect. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import { startTestServer } from './helpers/testServer.js'

let ctx
let env
let helper
let mailApi
let mailbox
let realFetch
let realEmail
let calls

before(async () => {
  ctx = await startTestServer()
  env = (await ctx.load('config/env.js')).env
  helper = (await ctx.load('helpers/helper.js')).default
  mailApi = await ctx.load('helpers/mailApi.js')
  mailbox = (await ctx.load('helpers/mailbox.js')).mailbox
  realFetch = globalThis.fetch
  realEmail = { ...env.email }
})
after(async () => {
  globalThis.fetch = realFetch
  Object.assign(env.email, realEmail)
  await ctx?.stop()
})
beforeEach(() => {
  calls = []
  Object.assign(env.email, realEmail, { apiKey: 'test-key-123', configured: true, from: 'Vartiq <support@test.io>', replyTo: '' })
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options, body: options.body ? JSON.parse(options.body) : undefined })
    return new Response(JSON.stringify({ messageId: '<sent-1@smtp-relay.test>' }), { status: 201, headers: { 'content-type': 'application/json' } })
  }
})

describe('parseAddress', () => {
  test('reads a name and an address, or a bare address', () => {
    assert.deepEqual(mailApi.parseAddress('Vartiq <a@b.com>'), { name: 'Vartiq', email: 'a@b.com' })
    assert.deepEqual(mailApi.parseAddress('a@b.com'), { email: 'a@b.com' })
    assert.deepEqual(mailApi.parseAddress('"X Y" <q@r.io>'), { name: 'X Y', email: 'q@r.io' })
  })
})

describe('helper.sendEmail with BREVO_API_KEY', () => {
  test('posts to the HTTPS API with the key in a header (never in the body or the URL)', async () => {
    await helper.sendEmail({ to: 'agent@test.io', subject: 'You are invited', heading: 'Hi', content: '<p>Welcome</p>' })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email')
    assert.equal(calls[0].options.headers['api-key'], 'test-key-123')
    assert.ok(!calls[0].url.includes('test-key-123') && !calls[0].options.body.includes('test-key-123'))
    assert.deepEqual(calls[0].body.sender, { name: 'Vartiq', email: 'support@test.io' })
    assert.deepEqual(calls[0].body.to, [{ email: 'agent@test.io' }])
    assert.equal(calls[0].body.subject, 'You are invited')
    assert.match(calls[0].body.htmlContent, /Welcome/)
  })

  test('sets Reply-To when EMAIL_REPLY_TO is configured, so answers reach the right inbox', async () => {
    env.email.replyTo = 'help@test.io'
    await helper.sendEmail({ to: 'a@test.io', subject: 'S', heading: 'H', content: '<p>x</p>' })
    assert.deepEqual(calls[0].body.replyTo, { email: 'help@test.io' })
  })

  test('campaign headers (unsubscribe) are passed on', async () => {
    await helper.sendEmail({ to: 'a@test.io', subject: 'S', heading: 'H', content: '<p>x</p>', headers: { 'List-Unsubscribe': '<https://x.test/u>' } })
    assert.equal(calls[0].body.headers['List-Unsubscribe'], '<https://x.test/u>')
  })

  test('a refusal from the provider throws, and the message never contains the key', async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Sender not verified' }), { status: 400, headers: { 'content-type': 'application/json' } })
    await assert.rejects(helper.sendEmail({ to: 'a@test.io', subject: 'S', heading: 'H', content: '<p>x</p>' }), (error) => {
      assert.match(error.message, /400/)
      assert.match(error.message, /Sender not verified/)
      assert.ok(!error.message.includes('test-key-123'))
      return true
    })
  })

  test('email counts as configured with only the API key and a sender (no SMTP login needed)', () => {
    assert.equal(helper.isEmailConfigured(), true)
  })
})

describe('mailbox.send when SMTP cannot connect', () => {
  const config = { address: 'support@test.io', user: 'support@test.io', password: 'x', smtpHost: '127.0.0.1', smtpPort: 1, smtpSecure: false }

  test('falls back to the HTTPS API, keeps the reply threaded and returns the Message-ID', async () => {
    const id = await mailbox.send(config, {
      to: ['customer@test.io'],
      subject: 'Re: Order',
      text: 'On its way',
      messageId: '<own-1@test.io>',
      inReplyTo: '<cust-1@mail.test>',
      references: ['<cust-1@mail.test>'],
    })
    assert.equal(id, '<sent-1@smtp-relay.test>')
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].body.sender, { email: 'support@test.io' })
    assert.equal(calls[0].body.headers['In-Reply-To'], '<cust-1@mail.test>')
    assert.equal(calls[0].body.headers.References, '<cust-1@mail.test>')
    assert.equal(calls[0].body.textContent, 'On its way')
  })

  test('without an API key the SMTP error is thrown as before', async () => {
    env.email.apiKey = ''
    await assert.rejects(mailbox.send(config, { to: ['c@test.io'], subject: 'S', text: 't', messageId: '<m@test.io>' }))
    assert.equal(calls.length, 0)
  })
})
