// Tests for the identity fields of the User model (agents are users with role "agent"): userId, the phone split into calling code /
// mobile number / E.164, the verification flags, the required email and password hash, and the migration for older accounts.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let migrate

before(async () => {
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  migrate = (await ctx.load('scripts/migrateUserIdentity.js')).migrateUserIdentity
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})

const make = (extra = {}) => ({ name: 'Priya', email: `priya${Math.random().toString(36).slice(2)}@test.io`, password: 'Strong@123', role: 'agent', ...extra })

describe('User identity fields', () => {
  test('a new agent gets their email as userId, with safe defaults, a hashed password and the phone split into parts', async () => {
    const one = await User.create(make({ phone: '+91 98765 43210' }))
    const two = await User.create(make())
    assert.equal(one.userId, one.email)
    assert.equal(two.userId, two.email)
    assert.deepEqual([one.countryCallingCode, one.mobileNumber, one.phoneE164], ['+91', '9876543210', '+919876543210'])
    assert.equal(one.phone, '+91 98765 43210', 'the typed phone is kept as it was')
    assert.deepEqual([one.emailVerified, one.phoneVerified], [false, false])
    assert.deepEqual([two.countryCallingCode, two.mobileNumber, two.phoneE164], ['', '', ''])
    const stored = await User.findById(one._id).select('+password')
    assert.notEqual(stored.password, 'Strong@123')
    assert.ok(await stored.comparePassword('Strong@123'))
    assert.equal(one.role, 'agent')
    assert.equal(one.status, 'active')
  })

  test('changing the phone updates the parts and clears phoneVerified; clearing it empties them', async () => {
    const agent = await User.create(make({ phone: '+919876543210' }))
    agent.phoneVerified = true
    await agent.save()
    agent.phone = '+14155552671'
    await agent.save()
    assert.deepEqual([agent.countryCallingCode, agent.mobileNumber, agent.phoneE164, agent.phoneVerified], ['+1', '4155552671', '+14155552671', false])
    agent.phone = ''
    await agent.save()
    assert.deepEqual([agent.countryCallingCode, agent.mobileNumber, agent.phoneE164], ['', '', ''])
  })

  test('an older free-text phone still saves; the parts stay empty and nothing throws', async () => {
    const agent = await User.create(make({ phone: '98765 43210' }))
    assert.equal(agent.phone, '98765 43210')
    assert.equal(agent.phoneE164, '')
  })

  test('userId follows the email when it changes, and is stored lower-case', async () => {
    const agent = await User.create(make({ email: 'First@Test.io' }))
    assert.equal(agent.userId, 'first@test.io')
    agent.email = 'second@test.io'
    await agent.save()
    assert.equal((await User.findById(agent._id)).userId, 'second@test.io')
  })

  test('the email is still required and unique', async () => {
    await assert.rejects(User.create(make({ email: undefined })), /email/i)
    const first = await User.create(make({ email: 'dup@test.io' }))
    await assert.rejects(User.create(make({ email: first.email })), /duplicate|E11000/i)
  })

  test('creating an agent through the API fills the parts and returns them to the admin', async () => {
    const res = await request(ctx.baseUrl)
      .post('/v1/team/agents')
      .set({ Authorization: `Bearer ${fx.tokens.admin}` })
      .send({ name: 'Nia', email: 'nia-identity@test.io', phone: '+919876543210' })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.userId, 'nia-identity@test.io')
    assert.deepEqual([res.body.data.countryCallingCode, res.body.data.mobileNumber, res.body.data.phoneE164], ['+91', '9876543210', '+919876543210'])
    assert.deepEqual([res.body.data.emailVerified, res.body.data.phoneVerified], [false, false])
    assert.equal(res.body.data.password, undefined)
  })
})

describe('one phone number, one account', () => {
  const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })

  test('two accounts cannot hold the same number, however it is typed', async () => {
    await User.create(make({ phone: '+91 98765 43210' }))
    await assert.rejects(User.create(make({ phone: '+919876543210' })), /duplicate|E11000/i)
    await User.create(make({ phone: '' }))
    await User.create(make({ phone: '' }))
  })

  test('creating, inviting and editing an agent refuse a number another account has (409)', async () => {
    const api = () => request(ctx.baseUrl)
    const first = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'One', email: 'one-phone@test.io', phone: '+919876543210' })
    assert.equal(first.status, 201)
    const create = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Two', email: 'two-phone@test.io', phone: '+91 98765 43210', password: 'Strong@123' })
    assert.equal(create.status, 409)
    const invite = await api().post('/v1/team/invite').set(asAdmin()).send({ name: 'Three', email: 'three-phone@test.io', countryCallingCode: '+91', mobileNumber: '98765 43210' })
    assert.equal(invite.status, 409)
    const other = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Four', email: 'four-phone@test.io', phone: '+919123456789', password: 'Strong@123' })
    assert.equal(other.status, 201)
    const edit = await api().patch(`/v1/team/agents/${other.body.data.id}`).set(asAdmin()).send({ phone: '+919876543210' })
    assert.equal(edit.status, 409)
    const same = await api().patch(`/v1/team/agents/${other.body.data.id}`).set(asAdmin()).send({ phone: '+919123456789', name: 'Four B' })
    assert.equal(same.status, 200, 'keeping your own number is fine')
    const none = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Five', email: 'five-phone@test.io', password: 'Strong@123' })
    assert.equal(none.status, 201, 'a phone stays optional')
  })

  test('My profile refuses a number another account has', async () => {
    await User.create(make({ phone: '+919876543210' }))
    const res = await request(ctx.baseUrl)
      .put('/v1/profile/update')
      .set({ Authorization: `Bearer ${fx.tokens.agentA}` })
      .send({ name: 'Agent A', email: 'agent-a-own@test.io', phone: '+919876543210' })
    assert.equal(res.status, 409)
  })
})

describe('migrateUserIdentity', () => {
  test('sets the userId of older accounts to their email and fills the phone parts, leaves unreadable phones alone, and can run again', async () => {
    const good = await User.create(make({ phone: '+919876543210' }))
    const legacy = await User.create(make({ phone: '12345' }))
    // Make them look like accounts saved before the fields existed.
    await User.collection.updateMany({ _id: { $in: [good._id, legacy._id] } }, { $unset: { userId: '', countryCallingCode: '', mobileNumber: '', phoneE164: '' } })
    const first = await migrate()
    assert.ok(first.userIds >= 2)
    const migrated = await User.findById(good._id)
    assert.equal(migrated.userId, migrated.email)
    assert.equal(migrated.phoneE164, '+919876543210')
    const untouched = await User.findById(legacy._id)
    assert.equal(untouched.phone, '12345')
    assert.equal(untouched.phoneE164, '')
    assert.deepEqual(await migrate(), { userIds: 0, phones: 0, duplicates: [] })
  })

  test('a number two old accounts share goes to the first and the second is reported, not broken', async () => {
    const a = await User.create(make({ phone: '+919876543210' }))
    const b = await User.create(make({ phone: '' }))
    await User.collection.updateMany({ _id: { $in: [a._id, b._id] } }, { $unset: { phoneE164: '', countryCallingCode: '', mobileNumber: '' } })
    await User.collection.updateOne({ _id: b._id }, { $set: { phone: '+91 98765 43210' } })
    const result = await migrate()
    assert.equal(result.duplicates.length, 1)
    assert.equal(await User.countDocuments({ phoneE164: '+919876543210' }), 1)
  })
})

describe('POST /team/agents/:id/send-code', () => {
  const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })

  test('emails an existing agent a fresh code, once a minute, and only for active agents', async () => {
    const api = () => request(ctx.baseUrl)
    const created = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Code', email: 'code-agent@test.io', countryCallingCode: '+91', mobileNumber: '9000088888' })
    assert.equal(created.status, 201)
    const id = created.body.data.id
    const wait = await api().post(`/v1/team/agents/${id}/send-code`).set(asAdmin()).send({})
    assert.equal(wait.status, 429, 'the invite code was sent a moment ago')
    await User.collection.updateOne({ email: 'code-agent@test.io' }, { $set: { resetCodeSentAt: new Date(Date.now() - 120 * 1000) } })
    const again = await api().post(`/v1/team/agents/${id}/send-code`).set(asAdmin()).send({})
    assert.equal(again.status, 200, again.body.message)
    assert.equal(again.body.data.email, 'code-agent@test.io')
    assert.equal(await User.countDocuments({ email: 'code-agent@test.io' }), 1)
    await User.collection.updateOne({ email: 'code-agent@test.io' }, { $set: { status: 'inactive', resetCodeSentAt: new Date(0) } })
    assert.equal((await api().post(`/v1/team/agents/${id}/send-code`).set(asAdmin()).send({})).status, 409)
  })

  test('is for admins only and an unknown agent is a 404', async () => {
    const api = () => request(ctx.baseUrl)
    const asAgent = { Authorization: `Bearer ${fx.tokens.agentA}` }
    assert.equal((await api().post(`/v1/team/agents/${fx.users.agentB.id}/send-code`).set(asAgent).send({})).status, 403)
    assert.equal((await api().post('/v1/team/agents/64b64b64b64b64b64b64b64b/send-code').set(asAdmin()).send({})).status, 404)
  })
})
