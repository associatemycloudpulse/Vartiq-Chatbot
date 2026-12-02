// What happens when an email or an SMS cannot be delivered: the person gets a clear error, no half-made account or code is left, a
// failed send does not start the resend cooldown, one channel failing never blocks the other, and the activation confirmation never
// undoes an activation. The mail server and the SMS provider are replaced by fakes. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let OtpChallenge
let AuditLog
let helper
let env
let logs
const realLog = console.log
const realError = console.error
const realFetch = globalThis.fetch
let realSendEmail
let realEmail
let realSms

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '100000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  OtpChallenge = (await ctx.load('models/otpChallenge.model.js')).default
  AuditLog = (await ctx.load('models/auditLog.model.js')).default
  helper = (await ctx.load('helpers/helper.js')).default
  env = (await ctx.load('config/env.js')).env
  realSendEmail = helper.sendEmail
  realEmail = { ...env.email }
  realSms = { ...env.sms }
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await OtpChallenge.deleteMany({})
  logs = []
  console.log = (...args) => {
    logs.push(args.join(' '))
  }
  console.error = () => {}
})
afterEach(() => {
  console.log = realLog
  console.error = realError
  globalThis.fetch = realFetch
  helper.sendEmail = realSendEmail
  Object.assign(env.email, realEmail)
  Object.assign(env.sms, realSms)
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const PASSWORD = 'Strong@123'

/** The mail server is "set up" but every send fails. */
const breakEmail = () => {
  env.email.configured = true
  helper.sendEmail = async () => {
    throw new Error('smtp is down')
  }
}
/** Emails are sent (into `sent`); the mobile provider answers with `status` for every SMS that contains `match`. */
const fakeProviders = ({ smsStatus = () => 201, sent = [] } = {}) => {
  env.email.configured = true
  helper.sendEmail = async (mail) => {
    sent.push(mail)
  }
  Object.assign(env.sms, { configured: true, accountSid: 'AC1', authToken: 'x', from: '+15005550006' })
  const smsBodies = []
  globalThis.fetch = async (url, init) => {
    const body = decodeURIComponent(init.body.toString().replace(/\+/g, ' '))
    smsBodies.push(body)
    return new Response('{}', { status: smsStatus(body) })
  }
  return { sent, smsBodies }
}
const invite = (extra = {}) =>
  api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Nisha Rao', email: 'nisha@test.io', countryCallingCode: '+91', mobileNumber: '98765 43210', ...extra })
const tokenFrom = (mail) => mail.content.match(/token=([A-Za-z0-9_-]{43})/)[1]
const post = (path, body) => api().post(`/v1/invitations/${path}`).send(body)

describe('email delivery fails', () => {
  test('an invitation that cannot be emailed is refused (502) and leaves no account behind, so the admin can try again', async () => {
    breakEmail()
    const res = await invite()
    assert.equal(res.status, 502)
    assert.equal(await User.countDocuments({ email: 'nisha@test.io' }), 0)
    assert.equal(await User.countDocuments({ phoneE164: '+919876543210' }), 0)
    // The mail server is back: the same invitation now works (the email and the number were not used up).
    const { sent } = fakeProviders()
    assert.equal((await invite()).status, 201)
    assert.equal(sent.length, 1)
  })

  test('a one-time code that cannot be emailed is refused (502), nothing is kept and the next try is not held back by the cooldown', async () => {
    const { sent } = fakeProviders()
    const created = await invite()
    assert.equal(created.status, 201)
    const token = tokenFrom(sent[0])
    breakEmail()
    const failed = await post('send-code', { token, channel: 'email' })
    assert.equal(failed.status, 502)
    assert.equal(await OtpChallenge.countDocuments(), 0)
    const { sent: later } = fakeProviders()
    const retry = await post('send-code', { token, channel: 'email' })
    assert.equal(retry.status, 200, 'no cooldown after a failed send')
    assert.equal(later.length, 1)
    assert.match(later[0].content, /\b\d{6}\b/)
  })

  test('in production a missing mail server is a clear 503 and no code or account is kept', async () => {
    env.isProduction = true
    try {
      env.email.configured = false
      const res = await invite()
      assert.equal(res.status, 503)
      assert.equal(await User.countDocuments({ email: 'nisha@test.io' }), 0)
    } finally {
      env.isProduction = false
    }
  })

  test('the activation confirmation email failing does not undo the activation; the SMS still goes out', async () => {
    const { sent, smsBodies } = fakeProviders()
    await invite()
    const token = tokenFrom(sent[0])
    for (const channel of ['email', 'phone']) {
      await post('send-code', { token, channel })
      const code = channel === 'email' ? sent.at(-1).content.match(/\b(\d{6})\b/)[1] : smsBodies.at(-1).match(/(\d{6}) is your/)[1]
      assert.equal((await post('verify', { token, channel, code })).status, 200)
    }
    breakEmail()
    const done = await post('set-password', { token, password: PASSWORD, confirmPassword: PASSWORD })
    assert.equal(done.status, 200, done.body.message)
    assert.equal((await User.findOne({ email: 'nisha@test.io' })).status, 'active')
    const notice = await AuditLog.findOne({ action: 'agent.activation_notice' })
    assert.deepEqual([notice.meta.email, notice.meta.sms], [false, true])
    assert.match(smsBodies.at(-1), /Login ID: nisha@test\.io/)
    assert.equal(smsBodies.at(-1).includes(PASSWORD), false)
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'nisha@test.io', password: PASSWORD })).status, 200)
  })
})

describe('SMS delivery fails', () => {
  const setup = async (smsStatus) => {
    const providers = fakeProviders({ smsStatus })
    await invite()
    return { ...providers, token: tokenFrom(providers.sent[0]) }
  }

  test('a provider outage is a 502 "try again"; nothing is kept and the retry works at once', async () => {
    let status = 503
    const { token, smsBodies } = await setup((body) => (body.includes('verification') ? status : 201))
    const failed = await post('send-code', { token, channel: 'phone' })
    assert.equal(failed.status, 502)
    assert.match(failed.body.message, /try again/i)
    assert.equal(await OtpChallenge.countDocuments({ channel: 'phone' }), 0)
    status = 201
    assert.equal((await post('send-code', { token, channel: 'phone' })).status, 200, 'no cooldown after a failed send')
    assert.equal(smsBodies.filter((body) => body.includes('verification')).length, 2)
  })

  test('a number the provider refuses is a 400 that says so (retrying will not help)', async () => {
    const { token } = await setup((body) => (body.includes('verification') ? 400 : 201))
    const res = await post('send-code', { token, channel: 'phone' })
    assert.equal(res.status, 400)
    assert.match(res.body.message, /did not accept/)
    assert.equal(await OtpChallenge.countDocuments({ channel: 'phone' }), 0)
  })

  test('in production without an SMS provider the mobile code is a 503 and nothing is kept', async () => {
    const { token } = await setup(() => 201)
    env.sms.configured = false
    env.isProduction = true
    try {
      const res = await post('send-code', { token, channel: 'phone' })
      assert.equal(res.status, 503)
      assert.equal(await OtpChallenge.countDocuments(), 0)
    } finally {
      env.isProduction = false
    }
  })

  test('a failing SMS never blocks the email channel (and the other way round)', async () => {
    let smsStatus = 503
    const { token, sent } = await setup((body) => (body.includes('verification') ? smsStatus : 201))
    assert.equal((await post('send-code', { token, channel: 'phone' })).status, 502)
    assert.equal((await post('send-code', { token, channel: 'email' })).status, 200)
    const code = sent.at(-1).content.match(/\b(\d{6})\b/)[1]
    assert.equal((await post('verify', { token, channel: 'email', code })).status, 200)
    const status = (await post('status', { token })).body.data
    assert.deepEqual([status.channels.email.verified, status.channels.phone.verified], [true, false])

    breakEmail()
    smsStatus = 201
    assert.equal((await post('send-code', { token, channel: 'phone' })).status, 200, 'the SMS works while the email server is down')
  })
})
