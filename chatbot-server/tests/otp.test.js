// Tests for the one-time-code service (email and mobile verification): separate codes, hashed storage, 5-minute expiry, attempt
// limit, resend cooldown and single use. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let OtpChallenge
let otpService
let logs
const realLog = console.log

before(async () => {
  // The sign-in rate limit (30 per 15 minutes) would stop the many requests these tests make.
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  OtpChallenge = (await ctx.load('models/otpChallenge.model.js')).default
  otpService = (await ctx.load('services/otpService.js')).otpService
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await OtpChallenge.deleteMany({})
  // With no SMTP / SMS provider the service prints each code in the server log outside production: that is how a test reads it.
  logs = []
  console.log = (...args) => {
    logs.push(args.join(' '))
  }
  await User.updateOne({ email: fx.users.agentA.email }, { $set: { phone: '+919876543210', phoneE164: '+919876543210', countryCallingCode: '+91', mobileNumber: '9876543210' } })
})
afterEach(() => {
  console.log = realLog
})

const api = () => request(ctx.baseUrl)
const asA = () => ({ Authorization: `Bearer ${fx.tokens.agentA}` })
const send = (channel) => api().post('/v1/profile/verify/send').set(asA()).send({ channel })
const confirm = (channel, code) => api().post('/v1/profile/verify/confirm').set(asA()).send({ channel, code })
const userA = () => User.findById(fx.users.agentA._id)
const issueDirect = async (channel) => otpService.issue(await userA(), channel)
const challenge = async (channel) => OtpChallenge.findOne({ user: fx.users.agentA._id, channel })
/** The last code printed for a channel. */
const codeFor = (channel) => {
  const line = [...logs].reverse().find((entry) => entry.startsWith('[otp]') && entry.includes(channel === 'email' ? 'Email code' : 'Mobile code'))
  return line.match(/: (\d{6})$/)[1]
}
const wrongCode = (right) => (right === '000000' ? '111111' : '000000')

describe('issuing a code', () => {
  test('stores only a hash, expires in 5 minutes, and never returns the code', async () => {
    const res = await send('email')
    assert.equal(res.status, 200, res.body.message)
    assert.deepEqual([res.body.data.expiresInSeconds, res.body.data.resendInSeconds], [300, 60])
    const code = codeFor('email')
    assert.equal(JSON.stringify(res.body).includes(code), false, 'the code is not in the response')
    const row = await challenge('email')
    assert.match(row.codeHash, /^[0-9a-f]{64}$/)
    assert.notEqual(row.codeHash, code)
    assert.equal(JSON.stringify(row.toObject()).includes(code), false, 'the code is not stored')
    const lifetime = row.expiresAt.getTime() - row.sentAt.getTime()
    assert.equal(lifetime, 5 * 60 * 1000)
  })

  test('email and mobile codes are separate: different rows, each good only for its own channel', async () => {
    assert.equal((await send('email')).status, 200)
    assert.equal((await send('phone')).status, 200)
    assert.equal(await OtpChallenge.countDocuments({ user: fx.users.agentA._id }), 2)
    const [email, phone] = [codeFor('email'), codeFor('phone')]
    assert.match(email, /^\d{6}$/)
    assert.match(phone, /^\d{6}$/)
    assert.equal((await challenge('email')).codeHash === (await challenge('phone')).codeHash, false)
    // The mobile code cannot prove the email, and the other way round (unless two random codes happen to be equal).
    if (email !== phone) {
      assert.equal((await confirm('email', phone)).status, 400)
      assert.equal((await confirm('phone', email)).status, 400)
    }
    assert.equal((await confirm('phone', phone)).status, 200)
    const user = await userA()
    assert.deepEqual([user.emailVerified, user.phoneVerified], [false, true])
  })

  test('the mobile code needs a saved valid mobile number, and a verified channel is not sent to again', async () => {
    await User.updateOne({ _id: fx.users.agentA._id }, { $set: { phone: '', phoneE164: '', countryCallingCode: '', mobileNumber: '' } })
    assert.equal((await send('phone')).status, 400)
    assert.equal(await OtpChallenge.countDocuments(), 0)
    await send('email')
    assert.equal((await confirm('email', codeFor('email'))).status, 200)
    assert.equal((await send('email')).status, 409)
  })

  test('needs a signed-in person and a known channel', async () => {
    assert.equal((await api().post('/v1/profile/verify/send').send({ channel: 'email' })).status, 401)
    assert.equal((await send('fax')).status, 400)
    assert.equal((await confirm('email', 'abc')).status, 400)
    assert.equal((await confirm('email', '12345')).status, 400)
  })
})

describe('resend cooldown', () => {
  test('a second code inside 60 seconds is refused; after that it replaces the first, which stops working', async () => {
    assert.equal((await send('email')).status, 200)
    const first = codeFor('email')
    // Through the service: the HTTP route's duplicate-submit guard answers an identical repeat with 409 before the cooldown is reached.
    await assert.rejects(issueDirect('email'), (error) => error.status === 429 && error.message === 'otp.wait' && error.params.seconds > 0)
    assert.equal(codeFor('email'), first, 'no new code was made')

    await OtpChallenge.updateOne({ user: fx.users.agentA._id, channel: 'email' }, { $set: { sentAt: new Date(Date.now() - 61 * 1000) } })
    await issueDirect('email')
    const second = codeFor('email')
    assert.equal(await OtpChallenge.countDocuments({ user: fx.users.agentA._id, channel: 'email' }), 1)
    if (second !== first) assert.equal((await confirm('email', first)).status, 400, 'the older code is dead')
    assert.equal((await confirm('email', second)).status, 200)
  })

  test('two requests at the same moment make one code, not two', async () => {
    const results = await Promise.allSettled([issueDirect('email'), issueDirect('email'), issueDirect('email')])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.ok(results.filter((result) => result.status === 'rejected').every((result) => result.reason.status === 429))
    assert.equal(await OtpChallenge.countDocuments({ user: fx.users.agentA._id, channel: 'email' }), 1)
  })
})

describe('expiry, attempts and single use', () => {
  test('a code older than its expiry no longer works, and the row is removed by the TTL index', async () => {
    await send('email')
    const code = codeFor('email')
    await OtpChallenge.updateOne({ user: fx.users.agentA._id, channel: 'email' }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    const res = await confirm('email', code)
    assert.equal(res.status, 400)
    assert.equal((await userA()).emailVerified, false)
    const indexes = await OtpChallenge.collection.indexes()
    assert.ok(indexes.some((index) => index.key.expiresAt === 1 && index.expireAfterSeconds === 0))
  })

  test('five wrong codes lock it: the right code is refused afterwards and a new one is needed', async () => {
    await send('email')
    const code = codeFor('email')
    const wrong = wrongCode(code)
    for (let i = 1; i <= 4; i += 1) {
      const res = await confirm('email', wrong)
      assert.equal(res.status, 400)
      assert.match(res.body.message, new RegExp(`${5 - i} tries left`))
    }
    assert.equal((await confirm('email', wrong)).status, 400)
    assert.equal(await challenge('email'), null, 'the locked code is deleted')
    assert.equal((await confirm('email', code)).status, 400, 'even the right code is refused now')
    assert.equal((await userA()).emailVerified, false)
  })

  test('parallel guesses never get more than 5 tries in total', async () => {
    await send('email')
    const code = codeFor('email')
    const wrong = wrongCode(code)
    await Promise.all(Array.from({ length: 20 }, () => confirm('email', wrong)))
    const row = await challenge('email')
    assert.ok(row === null || row.attempts <= 5)
    assert.equal((await confirm('email', code)).status, 400)
  })

  test('a code works once: of two parallel requests with the right code, one passes', async () => {
    await send('email')
    const code = codeFor('email')
    const results = await Promise.all([confirm('email', code), confirm('email', code), confirm('email', code)])
    assert.equal(results.filter((res) => res.status === 200).length, 1)
    assert.equal(await challenge('email'), null)
    assert.equal((await confirm('email', code)).status, 409, 'and it cannot be used again')
    assert.equal((await userA()).emailVerified, true)
  })

  test('a code is tied to the address it was sent to: changing the email kills it', async () => {
    await send('email')
    const code = codeFor('email')
    await User.updateOne({ _id: fx.users.agentA._id }, { $set: { email: 'moved@test.io' } })
    assert.equal((await confirm('email', code)).status, 400)
    assert.equal((await User.findById(fx.users.agentA._id)).emailVerified, false)
  })

  test('changing the email through the profile resets emailVerified', async () => {
    await send('email')
    assert.equal((await confirm('email', codeFor('email'))).status, 200)
    const res = await api().put('/v1/profile/update').set(asA()).send({ name: 'Agent A', email: 'agent-a-new@test.io', phone: '+919876543210' })
    assert.equal(res.status, 200, res.body.message)
    assert.equal((await userA()).emailVerified, false)
  })
})

describe('delivery', () => {
  test('in production without a mail / SMS provider the request fails and no code is kept', async () => {
    const { env } = await ctx.load('config/env.js')
    env.isProduction = true
    try {
      const sms = await send('phone')
      assert.equal(sms.status, 503)
      assert.equal((await send('email')).status, 503)
      assert.equal(await OtpChallenge.countDocuments(), 0)
      assert.equal(logs.filter((line) => line.startsWith('[otp]')).length, 0, 'no code is printed in production')
      await assert.rejects(issueDirect('phone'), (error) => error.status === 503, 'a failed send does not start the cooldown')
    } finally {
      env.isProduction = false
    }
  })
})

describe('national SMS and the verification status', () => {
  test('SMS goes only to numbers of the configured country; the email code is not limited by it', async () => {
    await User.updateOne({ _id: fx.users.agentA._id }, { $set: { phone: '+14155552671', phoneE164: '+14155552671', countryCallingCode: '+1', mobileNumber: '4155552671' } })
    const res = await send('phone')
    assert.equal(res.status, 400)
    assert.match(res.body.message, /IN mobile numbers/)
    assert.equal(await OtpChallenge.countDocuments(), 0)
    assert.equal((await send('email')).status, 200)
  })

  test('a number the SMS provider refuses is reported as such, and nothing is kept', async () => {
    const { env } = await ctx.load('config/env.js')
    const real = { ...env.sms }
    Object.assign(env.sms, { configured: true, accountSid: 'AC1', authToken: 'x', from: '+15005550006' })
    const realFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('{}', { status: 400 })
    try {
      const rejected = await send('phone')
      assert.equal(rejected.status, 400)
      assert.match(rejected.body.message, /did not accept/)
      globalThis.fetch = async () => new Response('{}', { status: 503 })
      await OtpChallenge.deleteMany({})
      await assert.rejects(issueDirect('phone'), (error) => error.status === 502 && error.message === 'otp.send_failed')
      assert.equal(await OtpChallenge.countDocuments(), 0, 'a failed delivery does not start the cooldown')
      let sent
      globalThis.fetch = async (url, init) => {
        sent = { url, body: init.body.toString(), auth: init.headers.Authorization }
        return new Response('{}', { status: 201 })
      }
      await issueDirect('phone')
      assert.match(sent.url, /api\.twilio\.com.*AC1/)
      assert.match(sent.body, /To=%2B919876543210/)
      assert.match(sent.auth, /^Basic /)
    } finally {
      globalThis.fetch = realFetch
      Object.assign(env.sms, real)
    }
  })

  test('status shows each channel on its own: masked target, verified flag and its own resend countdown', async () => {
    const before = await api().get('/v1/profile/verify').set(asA())
    assert.equal(before.status, 200)
    const { channels } = before.body.data
    assert.deepEqual([channels.email.resendInSeconds, channels.phone.resendInSeconds], [0, 0])
    assert.match(channels.phone.target, /^\+91 \*+3210$/)
    assert.match(channels.email.target, /^.\*\*\*@/)
    assert.equal(JSON.stringify(before.body).includes(fx.users.agentA.email), false, 'the full address is not sent')

    await send('email')
    const after = (await api().get('/v1/profile/verify').set(asA())).body.data.channels
    assert.ok(after.email.resendInSeconds > 55 && after.email.resendInSeconds <= 60)
    assert.equal(after.phone.resendInSeconds, 0, 'the mobile channel is not held back by the email one')
    assert.equal((await send('phone')).status, 200, 'and can be sent straight away')

    assert.equal((await confirm('email', codeFor('email'))).status, 200)
    const done = (await api().get('/v1/profile/verify').set(asA())).body.data.channels
    assert.deepEqual([done.email.verified, done.phone.verified], [true, false])
  })
})
