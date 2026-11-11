// Tests for what the admin's agent table is given: name, email, phone, account status, invitation status, last sign-in, created date, and nothing secret.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '10000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})

const api = () => request(ctx.baseUrl)
const asAdmin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const list = async () => {
  const res = await api().get('/v1/team/agents').set(asAdmin())
  assert.equal(res.status, 200, res.body.message)
  return Object.fromEntries(res.body.data.map((agent) => [agent.email, agent]))
}
const invite = async (email, extra = {}) => {
  const res = await api().post('/v1/team/agents').set(asAdmin()).send({ name: 'Invited Ira', email, ...extra })
  assert.equal(res.status, 201, res.body.message)
  return res.body.data
}

describe('the agent table data', () => {
  test('each agent has name, email, phone, status, invitation, last sign-in and created date', async () => {
    await invite('ira@test.io', { countryCallingCode: '+91', mobileNumber: '9876543210' })
    await User.updateOne({ email: 'a@test.io' }, { lastLoginAt: new Date('2026-01-02T03:04:05Z') })
    const agents = await list()
    const ira = agents['ira@test.io']
    for (const key of ['id', 'name', 'email', 'phone', 'status', 'invitation', 'lastLoginAt', 'createdAt']) assert.ok(key in ira, key)
    assert.equal(ira.phone, '+919876543210')
    assert.equal(ira.lastLoginAt, null, 'never signed in')
    assert.ok(ira.createdAt)
    assert.equal(agents['a@test.io'].lastLoginAt, '2026-01-02T03:04:05.000Z')
  })

  test('never carries a password, a hash, an invitation token or a code', async () => {
    await invite('ira@test.io')
    const text = JSON.stringify((await api().get('/v1/team/agents').set(asAdmin())).body)
    assert.equal(/\$2[aby]\$/.test(text), false, 'no password hash')
    assert.doesNotMatch(text, /inviteTokenHash|resetCode"|"password"|refreshHash/)
  })

  test('only admins may read it', async () => {
    assert.equal((await api().get('/v1/team/agents').set({ Authorization: `Bearer ${fx.tokens.agentA}` })).status, 403)
    assert.equal((await api().get('/v1/team/agents')).status, 401)
  })
})

describe('the invitation status', () => {
  test('pending right after the invite, with when it was sent and when the link ends', async () => {
    await invite('ira@test.io')
    const { invitation, status } = (await list())['ira@test.io']
    assert.equal(status, 'pending_verification')
    assert.equal(invitation.status, 'pending')
    assert.ok(new Date(invitation.expiresAt) > new Date())
    assert.ok(invitation.sentAt)
  })

  test('expired once the link has run out, so the admin knows to send it again', async () => {
    const created = await invite('ira@test.io')
    await User.updateOne({ _id: created.id }, { inviteExpiresAt: new Date(Date.now() - 1000) })
    assert.equal((await list())['ira@test.io'].invitation.status, 'expired')
  })

  test('accepted for an agent with a password, whether active or deactivated', async () => {
    const agents = await list()
    assert.equal(agents['a@test.io'].invitation.status, 'accepted')
    assert.equal(agents['gone@test.io'].status, 'inactive')
    assert.equal(agents['gone@test.io'].invitation.status, 'accepted')
  })

  test('cancelled for an agent who was deactivated before accepting', async () => {
    const created = await invite('ira@test.io')
    const off = await api().post(`/v1/team/agents/${created.id}/deactivate`).set(asAdmin()); assert.equal(off.status, 200, JSON.stringify(off.body))
    assert.equal((await list())['ira@test.io'].invitation.status, 'cancelled')
  })

  test('the single-agent read, the create reply and a reactivation report the same status', async () => {
    const created = await invite('ira@test.io')
    assert.equal(created.invitation.status, 'pending')
    const one = await api().get(`/v1/team/agents/${created.id}`).set(asAdmin())
    assert.equal(one.body.data.invitation.status, 'pending')
    await api().post(`/v1/team/agents/${created.id}/deactivate`).set(asAdmin())
    const back = await api().post(`/v1/team/agents/${created.id}/reactivate`).set(asAdmin())
    assert.equal(back.body.data.status, 'pending_verification')
    assert.equal(back.body.data.invitation.status, 'pending', 'pending until the admin sends a new invitation')
  })
})
