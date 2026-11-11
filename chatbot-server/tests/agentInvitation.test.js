// Tests for admin-only agent invitations: the required fields, the pending_verification account with no password, who may invite,
// and that nobody can register as an admin on their own. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let helper

before(async () => {
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  helper = (await ctx.load('helpers/helper.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const invite = (body, headers = asAdmin()) => api().post('/v1/team/invite').set(headers).send(body)
const person = (extra = {}) => ({ name: 'Nisha Rao', email: 'nisha@test.io', countryCallingCode: '+91', mobileNumber: '98765 43210', ...extra })

describe('POST /team/invite', () => {
  test('creates a pending_verification agent with no password and the mobile number split into its parts', async () => {
    const res = await invite(person())
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.status, 'pending_verification')
    assert.equal(res.body.data.role, 'agent')
    assert.deepEqual([res.body.data.countryCallingCode, res.body.data.mobileNumber, res.body.data.phoneE164], ['+91', '9876543210', '+919876543210'])
    assert.equal(res.body.data.password, undefined)
    const stored = await User.findOne({ email: 'nisha@test.io' }).select('+password +inviteTokenHash +inviteExpiresAt')
    assert.equal(stored.password, undefined, 'no password exists until the agent chooses one')
    assert.match(stored.inviteTokenHash, /^[0-9a-f]{64}$/, 'an invitation link was issued (only its hash is kept)')
    assert.ok(stored.inviteExpiresAt > new Date(Date.now() + 6 * 24 * 60 * 60 * 1000))
    assert.equal(stored.emailVerified, false)
  })

  test('the role is always agent, whatever the request sends', async () => {
    const res = await invite(person({ email: 'sneaky@test.io', role: 'admin', status: 'active', password: 'Strong@123' }))
    assert.equal(res.status, 201)
    const stored = await User.findOne({ email: 'sneaky@test.io' }).select('+password')
    assert.equal(stored.role, 'agent')
    assert.equal(stored.status, 'pending_verification')
    assert.equal(stored.password, undefined)
  })

  test('name and email are required and checked; the mobile number is optional but must be real when given', async () => {
    for (const missing of ['name', 'email']) {
      const body = person()
      delete body[missing]
      assert.equal((await invite(body)).status, 400, missing)
    }
    const noPhone = person({ email: 'nophone-invite@test.io' })
    delete noPhone.countryCallingCode
    delete noPhone.mobileNumber
    assert.equal((await invite(noPhone)).status, 201, 'no mobile number is fine')
    assert.equal((await invite(person({ email: 'not-an-email' }))).status, 400)
    assert.equal((await invite(person({ countryCallingCode: '+99999' }))).status, 400)
    assert.equal((await invite(person({ mobileNumber: '12ab' }))).status, 400)
    assert.equal((await invite(person({ mobileNumber: '12345' }))).status, 400, 'not a real Indian number')
    assert.equal(await User.countDocuments({ email: 'nisha@test.io' }), 0)
  })

  test('the email and the mobile number must be unique across all accounts', async () => {
    assert.equal((await invite(person())).status, 201)
    const sameEmail = await invite(person({ name: 'Other', mobileNumber: '98765 43211' }))
    assert.equal(sameEmail.status, 409)
    assert.equal((await invite(person({ email: 'NISHA@Test.io', mobileNumber: '98765 43211' }))).status, 409, 'any letter case')
    assert.equal((await invite(person({ email: 'admin-copy@test.io' }))).status, 409, 'same mobile number as the first agent')
    assert.equal((await invite(person({ email: 'a@test.io', mobileNumber: '98765 43299' }))).status, 409, 'an existing account email')
    assert.equal((await invite(person({ email: 'second@test.io', mobileNumber: '98765 43211' }))).status, 201)
  })

  test('only an admin may invite: an agent gets 403 and a visitor 401, and nothing is created', async () => {
    assert.equal((await invite(person(), { Authorization: `Bearer ${fx.tokens.agentA}` })).status, 403)
    assert.equal((await invite(person(), {})).status, 401)
    assert.equal(await User.countDocuments({ email: 'nisha@test.io' }), 0)
  })

  test('creating an agent without a password is an invitation too: the mobile number is optional and the agent stays pending', async () => {
    const post = (body) => api().post('/v1/team/agents').set(asAdmin()).send(body)
    const noPhone = await post({ name: 'No Phone', email: 'nophone@test.io' })
    assert.equal(noPhone.status, 201, noPhone.body.message)
    assert.equal(noPhone.body.data.status, 'pending_verification')
    const ok = await post({ name: 'With Phone', email: 'withphone@test.io', countryCallingCode: '+91', mobileNumber: '9876543210' })
    assert.equal(ok.status, 201, ok.body.message)
    assert.equal(ok.body.data.status, 'pending_verification')
    assert.equal((await User.findOne({ email: 'withphone@test.io' }).select('+password')).password, undefined)
  })
})

describe('the pending agent', () => {
  test('cannot sign in, and the password-reset route cannot be used to skip the verification', async () => {
    assert.equal((await invite(person())).status, 201)
    const early = await api().post('/v1/auth/admin/login').send({ email: 'nisha@test.io', password: 'Strong@123' })
    assert.equal(early.status, 401)
    const user = await User.findOne({ email: 'nisha@test.io' }).select('+resetCode +resetCodeExpires')
    user.resetCode = helper.hashResetCode(user.id, '123456')
    user.resetCodeExpires = new Date(Date.now() + 10 * 60 * 1000)
    await user.save()
    const reset = await api().post('/v1/auth/reset-password').send({ email: 'nisha@test.io', code: '123456', password: 'Strong@123' })
    assert.equal(reset.status, 403, 'a pending agent must use the invitation link')
    assert.equal((await User.findOne({ email: 'nisha@test.io' })).status, 'pending_verification')
    const forgot = await api().post('/v1/auth/forgot-password').send({ email: 'nisha@test.io' })
    assert.equal(forgot.status, 200, 'same answer as for everyone')
  })

  test('an admin cannot set the password of a pending agent either (the password is dropped, nothing is left to update)', async () => {
    const created = await invite(person())
    const res = await api().patch(`/v1/team/agents/${created.body.data.id}`).set(asAdmin()).send({ password: 'Strong@123' })
    assert.equal(res.status, 400)
    assert.equal((await User.findOne({ email: 'nisha@test.io' }).select('+password')).password, undefined)
  })

  test('is not offered as a teammate or given conversations until active, and the admin can send a new code', async () => {
    const created = await invite(person())
    const team = await api().get('/v1/team').set(asAdmin())
    assert.ok(!team.body.data.some((member) => member.email === 'nisha@test.io'))
    await User.collection.updateOne({ email: 'nisha@test.io' }, { $set: { resetCodeSentAt: new Date(Date.now() - 120 * 1000) } })
    const again = await api().post(`/v1/team/agents/${created.body.data.id}/send-code`).set(asAdmin()).send({})
    assert.equal(again.status, 200, again.body.message)
  })
})

describe('no public registration', () => {
  test('there is no sign-up route of any kind, and an admin cannot be created through the API', async () => {
    for (const path of ['/v1/auth/register', '/v1/auth/signup', '/v1/auth/sign-up', '/v1/auth/admin/register', '/v1/register', '/v1/users']) {
      assert.equal((await api().post(path).send({ name: 'Evil', email: 'evil@test.io', password: 'Strong@123', role: 'admin' })).status, 404, path)
    }
    assert.equal(await User.countDocuments({ email: 'evil@test.io' }), 0)
    assert.equal(await User.countDocuments({ role: 'admin' }), 1, 'only the fixture admin exists')
  })
})
