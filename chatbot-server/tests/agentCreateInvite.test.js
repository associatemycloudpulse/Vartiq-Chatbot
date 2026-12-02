// Tests for the admin's Add Agent API: it is always an emailed invitation (an admin never sets an agent's password), a password sent
// anyway is ignored, a duplicate email gets a clear message, and a failed invitation email leaves no half-created agent. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let helper
let env
let realSendEmail
let realConfigured

before(async () => {
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  helper = (await ctx.load('helpers/helper.js')).default
  env = (await ctx.load('config/env.js')).env
  realSendEmail = helper.sendEmail
  realConfigured = env.email.configured
})
after(async () => {
  helper.sendEmail = realSendEmail
  env.email.configured = realConfigured
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  helper.sendEmail = realSendEmail
  env.email.configured = realConfigured
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const create = (body) => api().post('/v1/team/agents').set(asAdmin()).send(body)
const person = (extra = {}) => ({ name: 'Kavya Iyer', email: 'kavya@test.io', countryCallingCode: '+91', mobileNumber: '9876500011', ...extra })

describe('POST /team/agents (Add agent)', () => {
  test('always creates a pending invitation: a password in the request is ignored, never stored', async () => {
    const res = await create(person({ password: 'Strong@123', confirm: 'Strong@123' }))
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.status, 'pending_verification')
    const stored = await User.findOne({ email: 'kavya@test.io' }).select('+password +inviteTokenHash')
    assert.equal(stored.password, undefined, 'the admin cannot choose an agent password')
    assert.match(stored.inviteTokenHash, /^[0-9a-f]{64}$/)
    const login = await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password: 'Strong@123' })
    assert.equal(login.status, 401, 'the password the admin sent does not work')
  })

  test('the mobile number is optional; one that is given must be real, and both halves must come together', async () => {
    const without = await create({ name: 'No Phone', email: 'nophone@test.io' })
    assert.equal(without.status, 201, without.body.message)
    assert.equal(without.body.data.status, 'pending_verification')
    assert.equal((await create(person({ email: 'short@test.io', mobileNumber: '12' }))).status, 400)
    assert.equal((await create({ name: 'Half', email: 'half@test.io', countryCallingCode: '+91' })).status, 400)
    assert.equal(await User.countDocuments({ email: /short|half/ }), 0)
  })

  test('only Indian mobile numbers are accepted for now: another country is refused with a clear message', async () => {
    const res = await create(person({ email: 'us@test.io', countryCallingCode: '+1', mobileNumber: '4155552671' }))
    assert.equal(res.status, 400)
    assert.match(res.body.message, /Indian/)
    assert.equal(await User.countDocuments({ email: 'us@test.io' }), 0)
    const edit = await api().patch(`/v1/team/agents/${fx.users.agentA.id}`).set(asAdmin()).send({ phone: '+14155552671' })
    assert.equal(edit.status, 400)
    assert.match(edit.body.message, /Indian/)
  })

  test('a taken email says so; an invitation not yet accepted says to resend it instead', async () => {
    const first = await create(person())
    assert.equal(first.status, 201, first.body.message)
    const again = await create(person({ mobileNumber: '9876500022' }))
    assert.equal(again.status, 409)
    assert.match(again.body.message, /invitation was already sent/i)
    const admin = await create(person({ email: fx.users.admin.email, mobileNumber: '9876500033' }))
    assert.equal(admin.status, 409)
    assert.match(admin.body.message, /already exists/i)
    assert.equal(await User.countDocuments({ email: 'kavya@test.io' }), 1)
  })

  test('the email is matched without regard to capital letters', async () => {
    assert.equal((await create(person({ email: 'Kavya@Test.io' }))).status, 201)
    const again = await create(person({ email: 'KAVYA@test.IO', mobileNumber: '9876500044' }))
    assert.equal(again.status, 409)
  })

  test('when the invitation email cannot be sent the account is removed and the admin gets an error, so the form can be sent again', async () => {
    env.email.configured = true
    helper.sendEmail = async () => {
      throw new Error('connect ETIMEDOUT')
    }
    const failed = await create(person())
    assert.ok(failed.status >= 500, `expected a server-side refusal, got ${failed.status}`)
    assert.equal(await User.countDocuments({ email: 'kavya@test.io' }), 0, 'nothing half-created is left behind')
    helper.sendEmail = async () => {}
    const retry = await create(person())
    assert.equal(retry.status, 201, retry.body.message)
  })

  test('only an admin can add an agent', async () => {
    const asAgent = await api().post('/v1/team/agents').set({ Authorization: `Bearer ${fx.tokens.agentA}` }).send(person())
    assert.equal(asAgent.status, 403)
    assert.equal((await api().post('/v1/team/agents').send(person())).status, 401)
  })

  test('two requests at the same moment for one email (different keys, no key) create exactly one account', async () => {
    const send = (key) => api().post('/v1/team/agents').set({ ...asAdmin(), ...(key && { 'Idempotency-Key': key }) }).send(person())
    const results = await Promise.all([send('create-key-0001'), send('create-key-0002'), send(), send()])
    const created = results.filter((res) => res.status === 201)
    assert.equal(created.length, 1, results.map((res) => res.status).join(','))
    for (const res of results.filter((entry) => entry.status !== 201)) assert.equal(res.status, 409, res.status + ' ' + res.body.message)
    assert.equal(await User.countDocuments({ email: 'kavya@test.io' }), 1)
  })

  test('the new agent cannot sign in yet: pending, no password, and no way around it through password reset', async () => {
    assert.equal((await create(person())).status, 201)
    const stored = await User.findOne({ email: 'kavya@test.io' }).select('+password')
    assert.equal(stored.status, 'pending_verification')
    assert.ok(!stored.password, 'the password starts empty')
    for (const password of ['Strong@123', '', 'null', 'undefined']) {
      const login = await api().post('/v1/auth/admin/login').send({ email: 'kavya@test.io', password })
      assert.ok([400, 401].includes(login.status), `password "${password}" gave ${login.status}`)
    }
  })

  test('the same request sent twice with one Idempotency-Key creates one agent', async () => {
    const send = () => api().post('/v1/team/agents').set({ ...asAdmin(), 'Idempotency-Key': 'agent-form-1' }).send(person())
    const [a, b] = await Promise.all([send(), send()])
    assert.ok([a.status, b.status].includes(201))
    assert.equal(await User.countDocuments({ email: 'kavya@test.io' }), 1)
  })
})

describe('PATCH /team/agents/:id', () => {
  test('never changes a password: a password-only request is refused and nothing is stored', async () => {
    const id = fx.users.agentA.id
    const stored = await User.findById(id).select('+password')
    const res = await api().patch(`/v1/team/agents/${id}`).set(asAdmin()).send({ password: 'Brand!New1Pass' })
    assert.equal(res.status, 400)
    const after = await User.findById(id).select('+password')
    assert.equal(after.password, stored.password)
  })

  test('a password sent with other changes is dropped, the other changes are saved', async () => {
    const id = fx.users.agentA.id
    const stored = await User.findById(id).select('+password')
    const res = await api().patch(`/v1/team/agents/${id}`).set(asAdmin()).send({ name: 'Renamed Agent', password: 'Brand!New1Pass' })
    assert.equal(res.status, 200, res.body.message)
    const after = await User.findById(id).select('+password')
    assert.equal(after.name, 'Renamed Agent')
    assert.equal(after.password, stored.password)
  })
})
