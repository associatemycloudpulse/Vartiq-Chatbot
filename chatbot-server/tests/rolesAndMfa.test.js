// Superadmin, Roles & Permissions (restricting admins and agents) and two-step sign-in (MFA) for superadmin, admin and agent.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let superAdmin
let superToken

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '1000'
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  const { resetRestrictionCache } = await ctx.load('helpers/rolePermissions.js')
  resetRestrictionCache()
  const RoleRestriction = (await ctx.load('models/roleRestriction.model.js')).default
  await RoleRestriction.deleteMany({})
  superAdmin = await ctx.models.User.create({ name: 'Boss', email: 'boss@test.io', password: PASSWORD, role: 'superadmin' })
  superToken = ctx.helper.generateAuthToken(superAdmin)
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const PASSWORD = 'Test@12345'

/** The code a sign-in emailed: no email is configured in tests, so the server prints it; read it back from the stored hash instead. */
const codeFor = async (email) => {
  const user = await ctx.models.User.findOne({ email }).select('+mfaCode')
  for (let n = 0; n < 1_000_000; n += 1) {
    const code = String(n).padStart(6, '0')
    if (ctx.helper.hashResetCode(`mfa:${user.id}`, code) === user.mfaCode) return code
  }
  throw new Error('no code')
}

describe('roles and permissions', () => {
  test('superadmin and admin may both reply to customers; the superadmin has every admin permission', async () => {
    const { rolePermissions, permission } = ctx.constant
    assert.ok(rolePermissions.superadmin.includes(permission.conversationPublicReply))
    assert.ok(rolePermissions.admin.includes(permission.conversationPublicReply))
    assert.ok(rolePermissions.superadmin.includes(permission.rolesManage))
  })

  test('an agent cannot open Roles & Permissions; superadmin and admin can', async () => {
    assert.equal((await api().get('/v1/roles').set(as(fx.tokens.agentA))).status, 403)
    const admin = await api().get('/v1/roles').set(as(fx.tokens.admin))
    assert.equal(admin.status, 200)
    assert.deepEqual(admin.body.data.roles.map((r) => r.role), ['agent'])
    const boss = await api().get('/v1/roles').set(as(superToken))
    assert.deepEqual(boss.body.data.roles.map((r) => r.role).sort(), ['admin', 'agent'])
  })

  test('an admin restricts agents: the removed permission is refused at once, the profile one cannot be removed', async () => {
    const allowed = ['conversation:view', 'conversation:queue', 'conversation:reply', 'conversation:status', 'conversation:assign', 'conversation:triage', 'quickReply:view', 'team:view']
    const save = await api().put('/v1/roles').set(as(fx.tokens.admin)).send({ role: 'agent', permissions: allowed })
    assert.equal(save.status, 200)
    const profile = save.body.data.permissions.find((p) => p.name === 'profile:manage')
    assert.equal(profile.allowed, true)
    assert.equal(save.body.data.permissions.find((p) => p.name === 'conversation:public_reply').allowed, false)
    const res = await api().post('/v1/conversations/retry-message').set(as(fx.tokens.agentA)).send({ conversationId: fx.ids.ofA, messageId: '0'.repeat(24) })
    assert.equal(res.status, 403)
    assert.equal((await api().get('/v1/profile').set(as(fx.tokens.agentA))).status, 200)
  })

  test('only a superadmin restricts admins; nobody restricts the superadmin or gives a role more than it has', async () => {
    const body = { role: 'admin', permissions: ['profile:manage'] }
    assert.equal((await api().put('/v1/roles').set(as(fx.tokens.admin)).send(body)).status, 403)
    assert.equal((await api().put('/v1/roles').set(as(superToken)).send({ role: 'superadmin', permissions: [] })).status, 403)
    assert.equal((await api().put('/v1/roles').set(as(superToken)).send({ role: 'agent', permissions: ['team:manage'] })).status, 400)
    assert.equal((await api().put('/v1/roles').set(as(superToken)).send(body)).status, 200)
    assert.equal((await api().get('/v1/team').set(as(fx.tokens.admin))).status, 403)
  })
})

describe('two-step sign-in (MFA)', () => {
  test('a superadmin always gets a code first and a session only after entering it', async () => {
    const first = await api().post('/v1/auth/admin/login').send({ email: 'boss@test.io', password: PASSWORD })
    assert.equal(first.status, 200)
    assert.equal(first.body.data.mfaRequired, true)
    assert.equal(ctx.sessionToken(first), '')
    const { mfaToken } = first.body.data
    const wrong = await api().post('/v1/auth/mfa/verify').send({ mfaToken, code: '000000' })
    assert.equal(wrong.status, 400)
    const ok = await api().post('/v1/auth/mfa/verify').send({ mfaToken, code: await codeFor('boss@test.io') })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.data.user.role, 'superadmin')
    assert.ok(ctx.sessionToken(ok))
  })

  test('an admin and an agent choose it in their profile; without it they sign in directly', async () => {
    for (const [email, token] of [['admin@test.io', fx.tokens.admin], ['a@test.io', fx.tokens.agentA]]) {
      assert.equal((await api().post('/v1/auth/admin/login').send({ email, password: PASSWORD })).body.data.mfaRequired, undefined)
      assert.equal((await api().put('/v1/profile/mfa').set(as(token)).send({ enabled: true, password: 'Wrong@12345' })).status, 400)
      assert.equal((await api().put('/v1/profile/mfa').set(as(token)).send({ enabled: true, password: PASSWORD })).status, 200)
      const login = await api().post('/v1/auth/admin/login').send({ email, password: PASSWORD })
      assert.equal(login.body.data.mfaRequired, true)
      const ok = await api().post('/v1/auth/mfa/verify').send({ mfaToken: login.body.data.mfaToken, code: await codeFor(email) })
      assert.equal(ok.status, 200)
      assert.ok(ctx.sessionToken(ok))
    }
  })

  test('a superadmin cannot turn it off, and too many wrong codes lock the code', async () => {
    assert.equal((await api().put('/v1/profile/mfa').set(as(superToken)).send({ enabled: false, password: PASSWORD })).status, 400)
    const { mfaToken } = (await api().post('/v1/auth/admin/login').send({ email: 'boss@test.io', password: PASSWORD })).body.data
    for (let n = 0; n < 5; n += 1) await api().post('/v1/auth/mfa/verify').send({ mfaToken, code: '000000' })
    const real = await codeFor('boss@test.io').catch(() => null)
    assert.equal(real, null)
    assert.equal((await api().post('/v1/auth/mfa/verify').send({ mfaToken, code: '123456' })).status, 400)
  })
})
