// Tests for the invitation email an agent receives: who it is for, the secure link (only its hash is stored, it expires), and the admin's
// Resend invitation (a new link replaces the old one; a failed resend leaves the old link working). Run with `npm test`.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let OtpChallenge
let helper
let env
let sent
let real

before(async () => {
  // The sign-in rate limit (30 / 15 min per address) would stop a test that makes many auth calls from one address.
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  OtpChallenge = (await ctx.load('models/otpChallenge.model.js')).default
  helper = (await ctx.load('helpers/helper.js')).default
  env = (await ctx.load('config/env.js')).env
  real = { sendEmail: helper.sendEmail, configured: env.email.configured }
})
after(async () => {
  helper.sendEmail = real.sendEmail
  env.email.configured = real.configured
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  sent = []
  env.email.configured = true
  helper.sendEmail = async (mail) => {
    sent.push(mail)
  }
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const create = (body) => api().post('/v1/team/agents').set(asAdmin()).send({ email: 'kavya@test.io', countryCallingCode: '+91', mobileNumber: '9876500011', ...body })
const tokenOf = (mail) => new URL(mail.content.match(/href="([^"]+)"/)[1]).searchParams.get('token')
const status = (token) => api().post('/v1/invitations/status').send({ token })
const resend = (id) => api().post(`/v1/team/agents/${id}/send-code`).set(asAdmin()).send({})
const clearCooldown = (email) => User.collection.updateOne({ email }, { $set: { resetCodeSentAt: new Date(Date.now() - 120 * 1000) } })

describe('the invitation email', () => {
  test('goes to the new agent right after the account is created, with their name, the Vartiq branding and a one-time link', async () => {
    const res = await create({ name: 'Kavya <b>Iyer</b>' })
    assert.equal(res.status, 201, res.body.message)
    assert.equal(sent.length, 1)
    const [mail] = sent
    assert.equal(mail.to, 'kavya@test.io')
    assert.match(mail.subject, /Vartiq/)
    assert.match(mail.content, /Hi Kavya &lt;b&gt;Iyer&lt;\/b&gt;/, 'the name is included, and escaped so it cannot inject HTML')
    assert.match(mail.content, /Accept the invitation/)
    assert.match(mail.content, /7 days/)
    assert.doesNotMatch(mail.content, /mobile/i, 'nothing asks the agent to verify a mobile number')
    assert.doesNotMatch(mail.content, /password:/i, 'no password is ever in the email')
  })

  test('the link holds a long random token; only its SHA-256 hash is stored, with an expiry about 7 days ahead', async () => {
    await create({ name: 'Kavya Iyer' })
    const token = tokenOf(sent[0])
    assert.match(token, /^[A-Za-z0-9_-]{43}$/)
    assert.match(sent[0].content, new RegExp(`/accept-invitation\\?token=${token}`))
    const stored = await User.findOne({ email: 'kavya@test.io' }).select('+inviteTokenHash +inviteExpiresAt')
    assert.equal(stored.inviteTokenHash, crypto.createHash('sha256').update(token).digest('hex'))
    assert.notEqual(stored.inviteTokenHash, token)
    const days = (stored.inviteExpiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)
    assert.ok(days > 6.9 && days <= 7.01, `expires in ${days} days`)
    assert.equal((await status(token)).status, 200, 'the link opens')
  })

  test('two agents never get the same link', async () => {
    await create({ name: 'One Agent' })
    await create({ name: 'Two Agent', email: 'two@test.io', mobileNumber: '9876500022' })
    assert.notEqual(tokenOf(sent[0]), tokenOf(sent[1]))
  })

  test('an expired link is refused, with the same answer as an unknown one', async () => {
    await create({ name: 'Kavya Iyer' })
    const token = tokenOf(sent[0])
    await User.collection.updateOne({ email: 'kavya@test.io' }, { $set: { inviteExpiresAt: new Date(Date.now() - 1000) } })
    const expired = await status(token)
    const unknown = await status('A'.repeat(43))
    assert.equal(expired.status, 404)
    assert.deepEqual(expired.body, unknown.body)
  })
})

describe('Resend invitation', () => {
  test('sends a new email with a new link; the old link stops working', async () => {
    const created = await create({ name: 'Kavya Iyer' })
    const oldToken = tokenOf(sent[0])
    await clearCooldown('kavya@test.io')
    const again = await resend(created.body.data.id)
    assert.equal(again.status, 200, again.body.message)
    assert.equal(sent.length, 2)
    const newToken = tokenOf(sent[1])
    assert.notEqual(newToken, oldToken)
    assert.equal((await status(oldToken)).status, 404, 'the old link no longer works')
    assert.equal((await status(newToken)).status, 200)
  })

  test('cannot be repeated within a minute, and only an admin may send it', async () => {
    const created = await create({ name: 'Kavya Iyer' })
    assert.equal((await resend(created.body.data.id)).status, 429)
    const asAgent = await api().post(`/v1/team/agents/${created.body.data.id}/send-code`).set({ Authorization: `Bearer ${fx.tokens.agentA}` }).send({})
    assert.equal(asAgent.status, 403)
    assert.equal(sent.length, 1, 'no second email went out')
  })

  test('when the email cannot be sent the admin gets an error, the agent keeps the link they already have, and a retry is allowed at once', async () => {
    const created = await create({ name: 'Kavya Iyer' })
    const oldToken = tokenOf(sent[0])
    await clearCooldown('kavya@test.io')
    helper.sendEmail = async () => {
      throw new Error('connect ETIMEDOUT')
    }
    const failed = await resend(created.body.data.id)
    assert.equal(failed.status, 502)
    assert.equal((await status(oldToken)).status, 200, 'the earlier link still works')
    assert.ok(await User.findOne({ email: 'kavya@test.io' }), 'the agent account is kept')
    helper.sendEmail = async (mail) => {
      sent.push(mail)
    }
    const retry = await resend(created.body.data.id)
    assert.equal(retry.status, 200, 'no cooldown after a failed send')
    assert.equal((await status(oldToken)).status, 404)
    assert.equal((await status(tokenOf(sent.at(-1)))).status, 200)
  })

  test('an agent who already accepted gets a password code, not an invitation link', async () => {
    const res = await resend(fx.users.agentA.id)
    assert.equal(res.status, 200, res.body.message)
    assert.ok(!sent.some((mail) => /accept-invitation/.test(mail.content ?? '')))
  })
})

// The email code step: the link alone is not enough, the agent must also type the 6-digit code emailed to the same address.
const codeOf = (mail) => mail.subject.match(/^(\d{6}) is your Vartiq verification code/)?.[1]
const post = (path, body) => api().post(`/v1/invitations/${path}`).send(body)
const PASSWORD = 'Agent@12345'
const setPassword = (token, extra = {}) => post('set-password', { token, password: PASSWORD, confirmPassword: PASSWORD, ...extra })
const sendCode = (token) => post('send-code', { token, channel: 'email' })
const verify = (token, code) => post('verify', { token, channel: 'email', code })
const newInvite = async (extra = {}) => {
  const res = await create({ name: 'Kavya Iyer', ...extra })
  assert.equal(res.status, 201, res.body.message)
  return tokenOf(sent.at(-1))
}

describe('the email code step (link + code, then the password)', () => {
  test('the whole journey with real emails: link, code, password, sign-in, and nothing can be repeated', async () => {
    const token = await newInvite()
    assert.equal((await status(token)).status, 200)

    // The link alone does not unlock the password.
    assert.equal((await setPassword(token)).status, 403)

    // The code arrives by email, to the same address the link went to.
    assert.equal((await sendCode(token)).status, 200)
    const mail = sent.at(-1)
    assert.equal(mail.to, 'kavya@test.io')
    const code = codeOf(mail)
    assert.match(code, /^\d{6}$/, 'a 6-digit code is in the subject')
    assert.match(mail.content, new RegExp(code))
    assert.match(mail.content, /Never share it/)

    // A wrong code is refused, the right one is accepted once.
    const wrong = code === '000000' ? '111111' : '000000'
    assert.equal((await verify(token, wrong)).status, 400)
    assert.equal((await setPassword(token)).status, 403, 'still locked after a wrong code')
    const ok = await verify(token, code)
    assert.equal(ok.status, 200, ok.body.message)
    assert.equal(ok.body.data.passwordReady, true)
    assert.equal((await verify(token, code)).status, 409, 'the code is single-use')

    // The password step: a weak password or a mismatch is refused, then a good one activates the account.
    assert.equal((await setPassword(token, { password: 'weak', confirmPassword: 'weak' })).status, 400)
    assert.equal((await setPassword(token, { confirmPassword: 'Different@123' })).status, 400)
    const done = await setPassword(token)
    assert.equal(done.status, 200, done.body.message)
    const stored = await User.findOne({ email: 'kavya@test.io' }).select('+password')
    assert.equal(stored.status, 'active')
    assert.equal(stored.emailVerified, true)
    assert.notEqual(stored.password, PASSWORD, 'only a hash is stored')

    // The agent can sign in, and neither the link nor the code works any more.
    const login = await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password: PASSWORD })
    assert.equal(login.status, 200, login.body.message)
    assert.equal(login.body.data.user.role, 'agent')
    assert.equal((await status(token)).status, 404)
    assert.equal((await setPassword(token, { password: 'Other@12345', confirmPassword: 'Other@12345' })).status, 404, 'the link cannot set a password again')
    assert.equal((await sendCode(token)).status, 404)
  })

  test('someone who only has the link (forwarded email, browser history) cannot set a password: the code goes to the inbox, not to them', async () => {
    const token = await newInvite()
    for (let attempt = 0; attempt < 3; attempt += 1) assert.equal((await setPassword(token, { password: `Attacker@12${attempt}` , confirmPassword: `Attacker@12${attempt}` })).status, 403)
    assert.equal((await User.findOne({ email: 'kavya@test.io' })).status, 'pending_verification')
    const response = await sendCode(token)
    assert.equal(response.status, 200)
    assert.equal(JSON.stringify(response.body).includes(codeOf(sent.at(-1))), false, 'the code is never in the API reply')
  })

  test('the code belongs to its own invitation: a code for one agent does not open another agent', async () => {
    const first = await newInvite()
    const second = await newInvite({ email: 'two@test.io', mobileNumber: '9876500022', name: 'Two Agent' })
    await sendCode(first)
    const firstCode = codeOf(sent.at(-1))
    const other = await verify(second, firstCode)
    assert.equal(other.status, 400)
    assert.equal((await setPassword(second)).status, 403)
  })

  test('five wrong tries use the code up, and a code is valid for five minutes only', async () => {
    const token = await newInvite()
    await sendCode(token)
    const code = codeOf(sent.at(-1))
    const wrong = code === '000000' ? '111111' : '000000'
    for (let attempt = 0; attempt < 5; attempt += 1) await verify(token, wrong)
    assert.notEqual((await verify(token, code)).status, 200, 'the right code no longer works after too many wrong tries')

    await User.collection.updateOne({ email: 'kavya@test.io' }, { $set: { resetCodeSentAt: new Date(Date.now() - 1000 * 1000) } })
    await OtpChallenge.updateMany({}, { $set: { sentAt: new Date(Date.now() - 120 * 1000) } })
    assert.equal((await sendCode(token)).status, 200, 'a new code can be asked for after the wait')
    const fresh = codeOf(sent.at(-1))
    await OtpChallenge.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    assert.notEqual((await verify(token, fresh)).status, 200, 'an expired code is refused')
  })

  test('a new code cannot be requested again within a minute', async () => {
    const token = await newInvite()
    assert.equal((await sendCode(token)).status, 200)
    assert.equal((await sendCode(token)).status, 429)
    assert.equal(sent.filter((mail) => codeOf(mail)).length, 1, 'only one code email went out')
  })

  test('when the code email cannot be sent the agent gets an error and may ask again straight away', async () => {
    const token = await newInvite()
    helper.sendEmail = async () => {
      throw new Error('connect ETIMEDOUT')
    }
    const failed = await sendCode(token)
    assert.ok(failed.status >= 500, `got ${failed.status}`)
    helper.sendEmail = async (mail) => {
      sent.push(mail)
    }
    const again = await sendCode(token)
    assert.equal(again.status, 200, 'no cooldown after a failed send')
    assert.ok(codeOf(sent.at(-1)))
  })
})
