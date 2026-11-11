// Tests for the session hardening: the write limiter counts cookie sessions, the profile picture is only loaded by the routes
// that return it, old roles are rewritten by a one-time migration instead of on every request, and in production a
// reset / invite code is never "sent" to the server log. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import express from 'express'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx

before(async () => {
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('write rate limit', () => {
  /** A tiny app with only the limiter and one write route, so the real 120-per-minute limit can be hit quickly. */
  const limitedApp = async () => {
    const { writeLimiter } = await ctx.load('middleware/rateLimiter.js')
    const app = express()
    app.set('trust proxy', false)
    app.use((req, res, next) => {
      req.__ = (key) => key
      next()
    })
    app.use(writeLimiter)
    app.all('/thing', (req, res) => res.json({ ok: true }))
    return app
  }

  test('a cookie session is limited per session, not only a Bearer token', async () => {
    const app = await limitedApp()
    const cookie = `chatbot_session=${fx.tokens.admin}`
    let last
    for (let i = 0; i < 121; i += 1) last = await request(app).post('/thing').set('Cookie', cookie)
    assert.equal(last.status, 429, 'the 121st cookie write in a minute is refused')
    // Another session is not affected, and neither are reads.
    assert.equal((await request(app).post('/thing').set('Cookie', `chatbot_session=${fx.tokens.agentA}`)).status, 200)
    assert.equal((await request(app).get('/thing').set('Cookie', cookie)).status, 200)
  })

  test('requests with no session are not counted here (the IP limiters cover them)', async () => {
    const app = await limitedApp()
    for (let i = 0; i < 125; i += 1) assert.equal((await request(app).post('/thing')).status, 200)
  })
})

describe('profile picture', () => {
  test('the auth check leaves it out; /auth/me and the profile routes return it', async () => {
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { avatar: PNG })
    const { findActiveUser } = await ctx.load('middleware/verifyToken.js')
    const checked = await findActiveUser(fx.tokens.agentA)
    assert.equal(checked.avatar, undefined, 'verifyToken does not read the picture')

    assert.equal((await api().get('/v1/auth/me').set(as(fx.tokens.agentA))).body.data.user.avatar, PNG)
    assert.equal((await api().get('/v1/profile').set(as(fx.tokens.agentA))).body.data.avatar, PNG)
  })

  test('saving other profile data keeps the picture', async () => {
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { avatar: PNG })
    const res = await api().put('/v1/profile/update').set(as(fx.tokens.agentA)).send({ name: 'Renamed', email: 'a@test.io' })
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.avatar, PNG)
    assert.equal((await ctx.models.User.findById(fx.users.agentA._id)).avatar, PNG)
  })
})

describe('old roles', () => {
  test('npm run migrate:roles rewrites them once; the request path only reads the stored role', async () => {
    const { migrateRoles } = await ctx.load('scripts/migrateRoles.js')
    await ctx.models.User.collection.updateOne({ _id: fx.users.agentA._id }, { $set: { role: 'Agent' } })
    await ctx.models.User.collection.updateOne({ _id: fx.users.agentB._id }, { $set: { role: 'Administrator' } })

    // Before the migration an old role is not recognised (no permission), and nothing rewrites it on the way.
    assert.equal((await api().get('/v1/profile').set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await ctx.models.User.collection.findOne({ _id: fx.users.agentA._id })).role, 'Agent')

    assert.deepEqual(await migrateRoles(), { Administrator: 1, Agent: 1 })
    assert.equal((await ctx.models.User.findById(fx.users.agentA._id)).role, 'agent')
    assert.equal((await ctx.models.User.findById(fx.users.agentB._id)).role, 'admin')
    assert.equal((await api().get('/v1/profile').set(as(fx.tokens.agentA))).status, 200)
    assert.deepEqual(await migrateRoles(), {}, 'safe to run again')
  })
})

describe('email not configured', () => {
  let logs
  let original
  beforeEach(() => {
    logs = []
    original = console.log
    console.log = (...args) => logs.push(args.join(' '))
  })
  afterEach(async () => {
    console.log = original
    const { env } = await ctx.load('config/env.js')
    env.isProduction = false
  })

  test('outside production the reset code and the invitation link are logged', async () => {
    assert.equal((await api().post('/v1/auth/forgot-password').send({ email: 'a@test.io' })).status, 200)
    assert.equal((await api().post('/v1/team/invite').set(as(fx.tokens.admin)).send({ name: 'New Agent', email: 'new@test.io', countryCallingCode: '+91', mobileNumber: '9000044444' })).status, 201)
    assert.equal(logs.filter((line) => /reset code/i.test(line)).length, 1)
    assert.equal(logs.filter((line) => /Invitation link for new@test\.io: .*\/accept-invitation\?token=/.test(line)).length, 1)
  })

  test('in production both requests fail and no code is logged or kept', async () => {
    const { env } = await ctx.load('config/env.js')
    env.isProduction = true

    const reset = await api().post('/v1/auth/forgot-password').send({ email: 'b@test.io' })
    assert.equal(reset.status, 503)
    assert.equal(reset.body.message, 'Email is not set up on this server, so the code cannot be sent. Contact your administrator.')
    const invite = await api().post('/v1/team/invite').set(as(fx.tokens.admin)).send({ name: 'Prod Agent', email: 'prod@test.io', countryCallingCode: '+91', mobileNumber: '9000055555' })
    assert.equal(invite.status, 503)
    assert.equal(await ctx.models.User.countDocuments({ email: 'prod@test.io' }), 0, 'the half-created account is removed')
    assert.equal(logs.filter((line) => /code/i.test(line)).length, 0, 'the real code is never logged in production')
    assert.equal((await ctx.models.User.findOne({ email: 'b@test.io' }).select('+resetCode')).resetCode, undefined)
  })
})
