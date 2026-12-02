// Tests for the invitation link an invited agent opens: verify the email and the mobile number independently, then choose a password
// (hashed on the server) which activates the account - only after both verifications. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let logs
const realLog = console.log

before(async () => {
  // Many requests from one address in one file: the sign-in rate limit is tested elsewhere.
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  // With no SMTP / SMS provider the link and the codes are printed in the server log outside production: that is how a test reads them.
  logs = []
  console.log = (...args) => {
    logs.push(args.join(' '))
  }
})
afterEach(() => {
  console.log = realLog
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const EMAIL = 'nisha@test.io'
const PASSWORD = 'Strong@123'

/** Invites Nisha and returns the token from the logged invitation link. */
const invite = async (extra = {}) => {
  const res = await api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Nisha Rao', email: EMAIL, countryCallingCode: '+91', mobileNumber: '98765 43210', ...extra })
  assert.equal(res.status, 201, res.body.message)
  return tokenFromLog()
}
const tokenFromLog = () => {
  const line = [...logs].reverse().find((entry) => entry.includes('Invitation link for'))
  return line.match(/token=([A-Za-z0-9_-]{43})/)[1]
}
const codeFor = (channel) => {
  const line = [...logs].reverse().find((entry) => entry.startsWith('[otp]') && entry.includes(channel === 'email' ? 'Email code' : 'Mobile code'))
  return line.match(/: (\d{6})$/)[1]
}
const post = (path, body) => api().post(`/v1/invitations/${path}`).send(body)
const sendCode = (token, channel) => post('send-code', { token, channel })
const verify = (token, channel) => post('verify', { token, channel, code: codeFor(channel) })
const setPassword = (token, extra = {}) => post('set-password', { token, password: PASSWORD, confirmPassword: PASSWORD, ...extra })
const stored = () => User.findOne({ email: EMAIL }).select('+password +inviteTokenHash')

describe('the invitation link', () => {
  test('the status shows who is invited and that nothing is verified yet, without the full address or number', async () => {
    const token = await invite()
    const res = await post('status', { token })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.name, 'Nisha Rao')
    assert.equal(res.body.data.passwordReady, false)
    assert.deepEqual([res.body.data.channels.email.verified, res.body.data.channels.phone.verified], [false, false])
    assert.equal(JSON.stringify(res.body).includes(EMAIL), false)
    assert.equal(JSON.stringify(res.body).includes('9876543210'), false)
  })

  test('an unknown, malformed or expired token is refused with the same answer', async () => {
    const token = await invite()
    assert.equal((await post('status', { token: 'A'.repeat(43) })).status, 404)
    assert.equal((await post('status', { token: 'short' })).status, 400)
    await User.updateOne({ email: EMAIL }, { $set: { inviteExpiresAt: new Date(Date.now() - 1000) } })
    assert.equal((await post('status', { token })).status, 404)
    assert.equal((await sendCode(token, 'email')).status, 404)
  })

  test('a new invitation from the admin replaces the old link', async () => {
    const first = await invite()
    const created = await User.findOne({ email: EMAIL })
    await User.collection.updateOne({ _id: created._id }, { $set: { resetCodeSentAt: new Date(Date.now() - 120 * 1000) } })
    const again = await api().post(`/v1/team/agents/${created.id}/send-code`).set(asAdmin()).send({})
    assert.equal(again.status, 200, again.body.message)
    const second = tokenFromLog()
    assert.notEqual(first, second)
    assert.equal((await post('status', { token: first })).status, 404)
    assert.equal((await post('status', { token: second })).status, 200)
  })

  test('only the hash of the token is stored', async () => {
    const token = await invite()
    const user = await stored()
    assert.notEqual(user.inviteTokenHash, token)
    assert.match(user.inviteTokenHash, /^[0-9a-f]{64}$/)
  })
})

describe('verifying the email', () => {
  test('the email code opens the password step; the mobile number is not needed', async () => {
    const token = await invite()
    let status = (await post('status', { token })).body.data
    assert.deepEqual([status.channels.email.verified, status.passwordReady], [false, false])

    assert.equal((await sendCode(token, 'email')).status, 200)
    const wrong = codeFor('email') === '000000' ? '111111' : '000000'
    assert.equal((await post('verify', { token, channel: 'email', code: wrong })).status, 400)
    const done = await verify(token, 'email')
    assert.equal(done.status, 200)
    assert.equal(done.body.data.passwordReady, true)
    status = (await post('status', { token })).body.data
    assert.deepEqual([status.channels.email.verified, status.channels.phone.verified, status.passwordReady], [true, false, true])
  })

  test('a code works only for the channel it was sent to, and only once', async () => {
    const token = await invite()
    await sendCode(token, 'email')
    await sendCode(token, 'phone')
    const [email, phone] = [codeFor('email'), codeFor('phone')]
    if (email !== phone) assert.equal((await post('verify', { token, channel: 'phone', code: email })).status, 400)
    assert.equal((await post('verify', { token, channel: 'email', code: email })).status, 200)
    assert.equal((await post('verify', { token, channel: 'email', code: email })).status, 409, 'already verified')
  })
})

describe('choosing the password', () => {
  test('is refused until the email is verified, however the request is made', async () => {
    const token = await invite()
    assert.equal((await setPassword(token)).status, 403)
    const user = await stored()
    assert.equal(user.password, undefined)
    assert.equal(user.status, 'pending_verification')
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: EMAIL, password: PASSWORD })).status, 401)
  })

  test('needs a strong password that matches its confirmation', async () => {
    const token = await invite()
    for (const channel of ['email']) {
      await sendCode(token, channel)
      await verify(token, channel)
    }
    assert.equal((await setPassword(token, { password: 'weak', confirmPassword: 'weak' })).status, 400)
    assert.equal((await setPassword(token, { confirmPassword: 'Different@123' })).status, 400)
    assert.equal((await post('set-password', { token, password: PASSWORD })).status, 400, 'the confirmation is required')
    assert.equal((await stored()).status, 'pending_verification')
  })

  test('after the email: the password is hashed, the account is active, the link is used up and the agent can sign in', async () => {
    const token = await invite()
    for (const channel of ['email']) {
      await sendCode(token, channel)
      await verify(token, channel)
    }
    const res = await setPassword(token)
    assert.equal(res.status, 200, res.body.message)

    const user = await stored()
    assert.equal(user.status, 'active')
    assert.deepEqual([user.emailVerified, user.phoneVerified], [true, false])
    assert.match(user.password, /^\$2[aby]\$\d\d\$/, 'a bcrypt hash')
    assert.notEqual(user.password, PASSWORD)
    assert.equal(user.inviteTokenHash, undefined, 'the link is used up')

    assert.equal((await post('status', { token })).status, 404)
    assert.equal((await setPassword(token, { password: 'Other@12345', confirmPassword: 'Other@12345' })).status, 404)
    const login = await api().post('/v1/auth/admin/login').send({ email: EMAIL, password: PASSWORD })
    assert.equal(login.status, 200, login.body.message)
  })

  test('two requests at the same moment set the password once', async () => {
    const token = await invite()
    for (const channel of ['email']) {
      await sendCode(token, channel)
      await verify(token, channel)
    }
    const results = await Promise.all([setPassword(token), setPassword(token, { password: 'Other@12345', confirmPassword: 'Other@12345' })])
    assert.equal(results.filter((res) => res.status === 200).length, 1)
  })
})

describe('the activation confirmation', () => {
  const activate = async () => {
    const token = await invite()
    for (const channel of ['email']) {
      await sendCode(token, channel)
      await verify(token, channel)
    }
    return token
  }

  test('goes to the registered email and mobile number with the login ID and the login URL, and never holds a password', async () => {
    const token = await activate()
    logs.length = 0
    assert.equal((await setPassword(token)).status, 200)
    const emailNotice = logs.find((line) => line.startsWith('[team] Email not configured. Activation notice for nisha@test.io'))
    const smsNotice = logs.find((line) => line.startsWith('[team] SMS not configured. Activation notice for +919876543210'))
    assert.ok(emailNotice, 'an email notice was made')
    assert.ok(smsNotice, 'an SMS notice was made')
    for (const notice of [emailNotice, smsNotice]) {
      assert.match(notice, /Login ID: nisha@test\.io/)
      assert.match(notice, /\/agent\/login/)
      assert.equal(notice.includes(PASSWORD), false, 'the password is never in it')
    }
    const AuditLog = (await ctx.load('models/auditLog.model.js')).default
    const entry = await AuditLog.findOne({ action: 'agent.activation_notice' })
    assert.deepEqual([entry.meta.email, entry.meta.sms], [true, true])
  })

  test('a failed SMS never undoes the activation, and the email still goes out', async () => {
    const { env } = await ctx.load('config/env.js')
    const real = { ...env.sms }
    Object.assign(env.sms, { configured: true, accountSid: 'AC1', authToken: 'x', from: '+15005550006' })
    const realFetch = globalThis.fetch
    const bodies = []
    // The code SMS works; the activation SMS (sent last) is refused by the provider.
    globalThis.fetch = async (url, init) => {
      const body = init.body.toString()
      bodies.push(body)
      if (body.includes('active')) return new Response('{}', { status: 503 })
      return new Response('{}', { status: 201 })
    }
    try {
      // The mobile code goes out as an SMS here (not into the log), so it is read from the request the provider received.
      const token = await invite()
      await sendCode(token, 'email')
      await verify(token, 'email')
      await sendCode(token, 'phone')
      const phoneCode = decodeURIComponent(bodies.find((body) => body.includes('verification')).replace(/\+/g, ' ')).match(/(\d{6}) is your/)[1]
      assert.equal((await post('verify', { token, channel: 'phone', code: phoneCode })).status, 200)
      logs.length = 0
      assert.equal((await setPassword(token)).status, 200)
      assert.equal((await stored()).status, 'active')
      assert.ok(logs.some((line) => line.startsWith('[team] Email not configured. Activation notice for nisha@test.io')))
      const AuditLog = (await ctx.load('models/auditLog.model.js')).default
      const entry = await AuditLog.findOne({ action: 'agent.activation_notice' })
      assert.deepEqual([entry.meta.email, entry.meta.sms], [true, false])
      const sent = decodeURIComponent(bodies.at(-1).replace(/\+/g, ' '))
      assert.match(sent, /Login ID: nisha@test\.io/)
      assert.equal(sent.includes(PASSWORD), false)
    } finally {
      globalThis.fetch = realFetch
      Object.assign(env.sms, real)
    }
  })
})

describe('inviting', () => {
  test('only an Indian mobile number is accepted for now, and nothing needs it verified', async () => {
    const foreign = await api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Sam', email: 'sam@test.io', countryCallingCode: '+1', mobileNumber: '4155552671' })
    assert.equal(foreign.status, 400)
    assert.match(foreign.body.message, /Indian/)
    assert.equal(await User.countDocuments({ email: 'sam@test.io' }), 0)
    const indian = await api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Sam', email: 'sam@test.io', countryCallingCode: '+91', mobileNumber: '9876500123' })
    assert.equal(indian.status, 201, indian.body.message)
    assert.equal((await User.findOne({ email: 'sam@test.io' })).phoneVerified, false, 'the number is stored, not verified')
  })

  test('the mobile number can be left out', async () => {
    const res = await api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Una', email: 'una@test.io' })
    assert.equal(res.status, 201, res.body.message)
    const saved = await User.findOne({ email: 'una@test.io' })
    assert.equal(saved.phone, '')
    assert.equal(saved.phoneE164 || '', '')
  })

  test('only one half of the mobile number (a code without a number, or the reverse) is refused', async () => {
    const post = (body) => api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Half', email: 'half@test.io', ...body })
    assert.equal((await post({ countryCallingCode: '+91' })).status, 400)
    assert.equal((await post({ mobileNumber: '9876543210' })).status, 400)
    assert.equal(await User.countDocuments({ email: 'half@test.io' }), 0)
  })
})
