// Permission guard for EVERY backend route: the list of routes is read from the real routers (so a new route cannot be forgotten), and
// each one must refuse a visitor with no token (401) and an agent (403) unless it is on the explicit allow-lists below. Admin-only
// areas (agent management, contacts, campaigns, reports, settings, audit, ...) therefore cannot be reached by an agent, and the inbox
// is the only dashboard area an agent may use. Also: pending and suspended agents cannot sign in or use a token.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '100000'
  process.env.RATE_LIMIT_API_PER_MINUTE = '100000'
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
const ID = '64b64b64b64b64b64b64b64b'

// Routes anybody may call without signing in (public website, sign-in, the invitation page, customer widget, provider webhooks, email
// tracking). Everything else needs a token. A path matches when it equals an entry or starts with an entry that ends in "/".
const PUBLIC = [
  '/v1/auth/admin/login',
  '/v1/auth/agent/login',
  // Renewing a session needs the refresh token (cookie or body), not an access token.
  '/v1/auth/refresh',
  '/v1/auth/customer/login',
  '/v1/auth/verify-otp',
  '/v1/auth/forgot-password',
  '/v1/auth/verify-reset-code',
  '/v1/auth/reset-password',
  '/v1/invitations/',
  '/v1/widget/',
  '/v1/webhooks/',
  '/v1/track/',
  '/v1/contacts/unsubscribe',
  // The public website: the demo-request form and the published help center (reading, counting a view, "was this helpful?").
  '/v1/marketing/demo-request',
  '/v1/help-center/articles',
  '/v1/help-center/articles/view',
  '/v1/help-center/articles/feedback',
]

// Any signed-in person may ask who they are and sign out; both only ever touch their own session.
const SELF = ['/v1/auth/me', '/v1/auth/logout']

// The ONLY routes an agent may use: the inbox (conversations), what the inbox needs (quick replies, who to assign to) and their own profile.
const AGENT_OK = (method, path) =>
  SELF.includes(path) ||
  path.startsWith('/v1/conversations/') ||
  (method === 'get' && (path === '/v1/quick-replies' || path === '/v1/team')) ||
  path === '/v1/profile' ||
  path.startsWith('/v1/profile/')

/** Walks a router (and routers inside it) and returns [{ method, path }] with `base` in front. */
const routesOf = (router, base = '') => {
  const found = []
  for (const layer of router.stack ?? []) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) found.push({ method, path: base + layer.route.path })
    } else if (layer.handle?.stack) {
      found.push(...routesOf(layer.handle, base))
    }
  }
  return found
}

const isPublic = (path) => PUBLIC.some((entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry))
const send = (route, token) => {
  const path = route.path.replace(/:[A-Za-z]+(\([^)]*\))?\??/g, ID).replace(/\{[^}]*\}/g, '')
  const req = api()[route.method](path)
  if (token) req.set({ Authorization: `Bearer ${token}` })
  return route.method === 'get' || route.method === 'delete' ? req : req.send({})
}

describe('every route enforces its permission on the server', () => {
  let routes
  before(async () => {
    const routers = (await ctx.load('routes/index.js')).default
    routes = routers
      .flatMap((router) => routesOf(router, '/v1'))
      // The list has the real /v1/... paths; routes mounted at the root (health checks, ...) are not part of this API.
      .filter((route) => route.path.startsWith('/v1/'))
  })

  test('the route list is read from the routers (a sanity check, so this file cannot pass by testing nothing)', () => {
    assert.ok(routes.length > 100, `only ${routes.length} routes found`)
    assert.ok(routes.some((route) => route.path === '/v1/team/agents' && route.method === 'post'))
    assert.ok(routes.some((route) => route.path === '/v1/invitations/set-password'))
  })

  test('without a token: every route that is not on the public list answers 401', async () => {
    const open = []
    for (const route of routes.filter((entry) => !isPublic(entry.path))) {
      const res = await send(route)
      if (res.status !== 401) open.push(`${route.method.toUpperCase()} ${route.path} -> ${res.status}`)
    }
    assert.deepEqual(open, [], 'these routes answered a visitor with no token')
  })

  test('as an agent: everything outside the inbox, quick replies, the team list and their own profile answers 403', async () => {
    const leaked = []
    for (const route of routes.filter((entry) => !isPublic(entry.path) && !AGENT_OK(entry.method, entry.path))) {
      const res = await send(route, fx.tokens.agentA)
      if (res.status !== 403) leaked.push(`${route.method.toUpperCase()} ${route.path} -> ${res.status}`)
    }
    assert.deepEqual(leaked, [], 'these routes were reachable by an agent')
  })

  test('as a legacy public user: no dashboard route works at all', async () => {
    const leaked = []
    for (const route of routes.filter((entry) => !isPublic(entry.path) && !SELF.includes(entry.path))) {
      const res = await send(route, fx.tokens.publicUser)
      if (res.status !== 403 && res.status !== 401) leaked.push(`${route.method.toUpperCase()} ${route.path} -> ${res.status}`)
    }
    assert.deepEqual(leaked, [])
  })

  test('as a customer (approved demo account): only the customer dashboard, their own profile and their own session are open', async () => {
    const helper = (await ctx.load('helpers/helper.js')).default
    const customer = await User.create({ name: 'Cust Omer', email: 'cust@test.io', password: 'Demo@12345', role: 'demo', demoExpiresAt: new Date(Date.now() + 86400000) })
    const token = helper.generateAuthToken(customer)
    const open = (route) => route.path.startsWith('/v1/customer/') || route.path === '/v1/profile' || route.path.startsWith('/v1/profile/') || SELF.includes(route.path)
    const leaked = []
    for (const route of routes.filter((entry) => !isPublic(entry.path) && !open(entry))) {
      const res = await send(route, token)
      if (res.status !== 403) leaked.push(`${route.method.toUpperCase()} ${route.path} -> ${res.status}`)
    }
    assert.deepEqual(leaked, [], 'these routes were reachable by a customer')
  })

  test('only an admin can manage agents: create, invite, edit, deactivate, delete, resend the invitation', async () => {
    const created = await api()
      .post('/v1/team/invite')
      .set({ Authorization: `Bearer ${fx.tokens.admin}` })
      .send({ name: 'Guard Test', email: 'guard@test.io', countryCallingCode: '+91', mobileNumber: '9000012345' })
    assert.equal(created.status, 201, created.body.message)
    const id = created.body.data.id
    const asAgent = { Authorization: `Bearer ${fx.tokens.agentA}` }
    const attempts = [
      api().post('/v1/team/invite').set(asAgent).send({ name: 'X', email: 'x@test.io', countryCallingCode: '+91', mobileNumber: '9000012346' }),
      api().post('/v1/team/agents').set(asAgent).send({ name: 'X', email: 'x@test.io', password: 'Strong@123' }),
      api().patch(`/v1/team/agents/${id}`).set(asAgent).send({ name: 'Hacked' }),
      api().post(`/v1/team/agents/${id}/deactivate`).set(asAgent).send({}),
      api().post(`/v1/team/agents/${id}/delete`).set(asAgent).send({}),
      api().post(`/v1/team/agents/${id}/send-code`).set(asAgent).send({}),
      api().get('/v1/team/agents').set(asAgent),
    ]
    for (const res of await Promise.all(attempts)) assert.equal(res.status, 403)
    const stored = await User.findById(id)
    assert.deepEqual([stored.name, stored.status], ['Guard Test', 'pending_verification'], 'nothing was changed')
  })
})

describe('pending and suspended agents', () => {
  test('a pending agent cannot sign in, and a token made for them is refused on every protected route', async () => {
    const res = await api()
      .post('/v1/team/invite')
      .set({ Authorization: `Bearer ${fx.tokens.admin}` })
      .send({ name: 'Pending One', email: 'pending@test.io', countryCallingCode: '+91', mobileNumber: '9000012347' })
    assert.equal(res.status, 201)
    for (const password of ['Strong@123', '', 'x'.repeat(40)]) {
      const login = await api().post('/v1/auth/admin/login').send({ email: 'pending@test.io', password: password || 'Strong@123' })
      assert.equal(login.status, 401)
    }
    const pending = await User.findOne({ email: 'pending@test.io' })
    const { generateAuthToken } = (await ctx.load('helpers/helper.js')).default
    const token = (await ctx.load('helpers/helper.js')).default.generateAuthToken(pending)
    for (const path of ['/v1/profile', '/v1/conversations/list', '/v1/quick-replies', '/v1/team']) {
      assert.equal((await api().get(path).set({ Authorization: `Bearer ${token}` })).status, 401, path)
    }
    assert.equal(typeof generateAuthToken, 'function')
  })

  test('a suspended (inactive) agent cannot sign in and a token issued earlier stops working', async () => {
    const token = fx.tokens.agentA
    assert.equal((await api().get('/v1/profile').set({ Authorization: `Bearer ${token}` })).status, 200)
    await User.updateOne({ _id: fx.users.agentA._id }, { $set: { status: 'inactive' } })
    assert.equal((await api().get('/v1/profile').set({ Authorization: `Bearer ${token}` })).status, 401)
    const login = await api().post('/v1/auth/admin/login').send({ email: fx.users.agentA.email, password: 'Test@12345' })
    assert.equal(login.status, 403)
  })
})
