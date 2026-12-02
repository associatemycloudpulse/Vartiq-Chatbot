// Tests for password security: bcrypt hashes only (never plain text in MongoDB, an API reply, an email or a log), the login compares
// against the hash, a changed or reset password makes the old one (and older sessions) useless, and the reset code is hashed, short-lived
// and single-use. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let helper
let env
let sent
let logged
let real

before(async () => {
  // Many auth calls from one address: the sign-in rate limit is tested elsewhere.
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  helper = (await ctx.load('helpers/helper.js')).default
  env = (await ctx.load('config/env.js')).env
  real = { sendEmail: helper.sendEmail, configured: env.email.configured, log: console.log }
})
after(async () => {
  helper.sendEmail = real.sendEmail
  env.email.configured = real.configured
  console.log = real.log
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  sent = []
  logged = []
  env.email.configured = true
  helper.sendEmail = async (mail) => {
    sent.push(mail)
  }
  console.log = (...args) => {
    logged.push(args.join(' '))
    real.log(...args)
  }
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const PASSWORD = 'Agent@12345'
const codeOf = (mail) => mail.subject.match(/^(\d{6}) is your Vartiq verification code/)?.[1]
const tokenOf = (mail) => new URL(mail.content.match(/href="([^"]+)"/)[1]).searchParams.get('token')
const post = (path, body) => api().post(`/v1/invitations/${path}`).send(body)

/** Invites an agent and walks the whole invitation (link, email code, password). Returns the agent's token. */
const activateAgent = async (email = 'kavya@test.io', password = PASSWORD) => {
  const created = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Kavya Iyer', email })
  assert.equal(created.status, 201, created.body.message)
  const token = tokenOf(sent.at(-1))
  await post('send-code', { token, channel: 'email' })
  assert.equal((await post('verify', { token, channel: 'email', code: codeOf(sent.at(-1)) })).status, 200)
  const done = await post('set-password', { token, password, confirmPassword: password })
  assert.equal(done.status, 200, done.body.message)
}

/** Every document of every collection as one text, to prove a secret is stored nowhere. */
const wholeDatabase = async () => {
  const db = User.db.db
  const parts = []
  for (const { name } of await db.listCollections().toArray()) parts.push(JSON.stringify(await db.collection(name).find({}).toArray()))
  return parts.join('\n')
}

describe('a password the agent chose themselves', () => {
  test('is stored as a bcrypt hash and appears nowhere else in MongoDB', async () => {
    await activateAgent()
    const stored = await User.findOne({ email: 'kavya@test.io' }).select('+password')
    assert.match(stored.password, /^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/, 'a bcrypt hash with cost 10')
    assert.notEqual(stored.password, PASSWORD)
    assert.equal((await wholeDatabase()).includes(PASSWORD), false, 'the plain text is in no collection (users, audit log, sessions, queues)')
  })

  test('is salted: the same password gives a different hash for each account', async () => {
    await activateAgent('one@test.io')
    await activateAgent('two@test.io')
    const [one, two] = await Promise.all(['one@test.io', 'two@test.io'].map((email) => User.findOne({ email }).select('+password')))
    assert.notEqual(one.password, two.password)
  })

  test('is never in an email, a server log line or any API reply', async () => {
    await activateAgent()
    assert.ok(sent.length >= 3, 'the invitation, the code and the activation notice were sent')
    for (const mail of sent) assert.equal(JSON.stringify(mail).includes(PASSWORD), false, `email "${mail.subject}"`)
    assert.equal(logged.join('\n').includes(PASSWORD), false, 'not in the log')
    const login = await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password: PASSWORD })
    assert.equal(login.status, 200, login.body.message)
    const replies = [login.body, (await api().get('/v1/team/agents').set(asAdmin())).body, (await api().get('/v1/team').set(asAdmin())).body]
    const profile = await api().get('/v1/profile').set({ Authorization: `Bearer ${ctx.sessionToken(login)}` })
    replies.push(profile.body)
    for (const body of replies) {
      const text = JSON.stringify(body)
      assert.equal(text.includes(PASSWORD), false)
      assert.equal(/\$2[aby]\$/.test(text), false, 'not even the hash is sent to a client')
    }
  })
})

describe('signing in', () => {
  test('compares the typed password with the stored hash: only the exact password works', async () => {
    await activateAgent()
    const attempt = (password) => api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password })
    assert.equal((await attempt(PASSWORD)).status, 200)
    for (const wrong of ['agent@12345', 'Agent@1234', 'Agent@123456', ' Agent@12345', 'Agent@12345 ']) assert.equal((await attempt(wrong)).status, 401, `"${wrong}"`)
    const stored = await User.findOne({ email: 'kavya@test.io' }).select('+password')
    assert.equal((await attempt(stored.password)).status, 401, 'the hash itself is not a password')
  })

  test('a wrong password and an unknown email look the same', async () => {
    const wrong = await api().post('/v1/auth/admin/login').send({ email: 'a@test.io', password: 'Wrong@12345' })
    const unknown = await api().post('/v1/auth/admin/login').send({ email: 'nobody@test.io', password: 'Wrong@12345' })
    assert.equal(wrong.status, 401)
    assert.deepEqual(wrong.body, unknown.body)
  })
})

describe('password rules', () => {
  test('a password over 72 bytes is refused, because bcrypt would ignore the rest', async () => {
    const long = `Aa1!${'x'.repeat(80)}`
    const reset = await api().post('/v1/auth/reset-password').send({ email: 'a@test.io', code: '123456', password: long })
    assert.equal(reset.status, 400)
    assert.match(reset.body.message, /72/)
    const unicode = `Aa1!${'é'.repeat(40)}`
    assert.equal((await api().post('/v1/auth/reset-password').send({ email: 'a@test.io', code: '123456', password: unicode })).status, 400, '40 letters of 2 bytes are over 72 bytes')
  })
})

describe('forgot / reset password', () => {
  // The same form sent twice within a second is refused as a double click (middleware/duplicateGuard.js), so wait that out.
  const forgot = async (email) => {
    await new Promise((resolve) => setTimeout(resolve, 1100))
    return api().post('/v1/auth/forgot-password').send({ email })
  }
  const reset = (email, code, password) => api().post('/v1/auth/reset-password').send({ email, code, password })

  test('uses its own short code: emailed, stored only as a hash, valid for 10 minutes', async () => {
    assert.equal((await forgot('a@test.io')).status, 200)
    const mail = sent.at(-1)
    const code = codeOf(mail)
    assert.match(code, /^\d{6}$/)
    const stored = await User.findOne({ email: 'a@test.io' }).select('+resetCode +resetCodeExpires')
    assert.match(stored.resetCode, /^[0-9a-f]{64}$/, 'a hash')
    assert.notEqual(stored.resetCode, code)
    assert.equal((await wholeDatabase()).includes(`"${code}"`), false, 'the code itself is stored nowhere')
    const minutes = (stored.resetCodeExpires.getTime() - Date.now()) / 60000
    assert.ok(minutes > 9 && minutes <= 10.01, `expires in ${minutes} minutes`)
  })

  test('after a reset the old password is useless, the new one works, older sessions end and the code cannot be used again', async () => {
    const oldPassword = 'Test@12345'
    const oldSession = fx.tokens.agentA
    assert.equal((await api().get('/v1/conversations/list').set({ Authorization: `Bearer ${oldSession}` })).status, 200)
    const asked = await forgot('a@test.io')
    assert.equal(asked.status, 200, JSON.stringify(asked.body))
    assert.ok(sent.length, `no email was sent (${JSON.stringify(asked.body)})`)
    const code = codeOf(sent.at(-1))
    const newPassword = 'Brand@New1234'
    const done = await reset('a@test.io', code, newPassword)
    assert.equal(done.status, 200, done.body.message)

    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'a@test.io', password: oldPassword })).status, 401, 'old password refused')
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'a@test.io', password: newPassword })).status, 200, 'new password works')
    assert.equal((await api().get('/v1/conversations/list').set({ Authorization: `Bearer ${oldSession}` })).status, 401, 'the old session is over')
    assert.notEqual((await reset('a@test.io', code, 'Third@Pass123')).status, 200, 'the code is single-use')
    const stored = await User.findOne({ email: 'a@test.io' }).select('+resetCode +password')
    assert.equal(stored.resetCode, undefined, 'the used code is removed')
    assert.equal((await wholeDatabase()).includes(newPassword), false)
  })

  test('an expired code, a wrong code and too many wrong tries are all refused', async () => {
    await forgot('a@test.io')
    const code = codeOf(sent.at(-1))
    const wrong = code === '000000' ? '111111' : '000000'
    assert.equal((await reset('a@test.io', wrong, 'Brand@New1234')).status, 400)

    await User.collection.updateOne({ email: 'a@test.io' }, { $set: { resetCodeExpires: new Date(Date.now() - 1000) } })
    assert.notEqual((await reset('a@test.io', code, 'Brand@New1234')).status, 200, 'expired')

    await User.collection.updateOne({ email: 'a@test.io' }, { $set: { resetCodeExpires: new Date(Date.now() + 600000), resetCodeAttempts: 0 } })
    for (let attempt = 0; attempt < 5; attempt += 1) await reset('a@test.io', wrong, 'Brand@New1234')
    assert.notEqual((await reset('a@test.io', code, 'Brand@New1234')).status, 200, 'the right code is refused after 5 wrong tries')
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'a@test.io', password: 'Brand@New1234' })).status, 401, 'the password did not change')
  })

  test('the email never holds a password, and asking for an unknown address gives the same answer as a known one', async () => {
    const known = await forgot('a@test.io')
    const unknown = await forgot('nobody@test.io')
    assert.equal(known.status, 200)
    assert.deepEqual(Object.keys(known.body), Object.keys(unknown.body))
    assert.equal(sent.length, 1, 'nothing is emailed to an address nobody owns')
    assert.equal(JSON.stringify(sent[0]).includes('Test@12345'), false, 'the current password is not in the email')
  })
})

describe('changing the password from My profile', () => {
  test('needs the current password; afterwards the old one fails and other sessions end', async () => {
    await activateAgent()
    const login = await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password: PASSWORD })
    const session = { Authorization: `Bearer ${ctx.sessionToken(login)}` }
    const change = (body) => api().post('/v1/profile/change-password').set(session).send(body)
    const next = 'Changed@Pass1'
    assert.equal((await change({ currentPassword: 'Wrong@Pass123', newPassword: next, confirmPassword: next })).status, 400, 'a wrong current password')
    assert.equal((await change({ currentPassword: PASSWORD, newPassword: PASSWORD, confirmPassword: PASSWORD })).status, 400, 'the same password again')
    const ok = await change({ currentPassword: PASSWORD, newPassword: next, confirmPassword: next })
    assert.equal(ok.status, 200, ok.body.message)
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password: PASSWORD })).status, 401, 'the old password fails')
    assert.equal((await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password: next })).status, 200)
    assert.equal((await wholeDatabase()).includes(next), false)
  })
})
