// The customer (approved demo) role: its own sign-in, its own read-only dashboard with sample data, and no way into the real dashboard.
// Admin, agent and customer each have their own door, and the API of one role is closed to the others. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let User
let helper
let customer
let customerToken

before(async () => {
  process.env.RATE_LIMIT_AUTH_PER_15_MINUTES = '100000'
  ctx = await startTestServer()
  User = (await ctx.load('models/user.model.js')).default
  helper = (await ctx.load('helpers/helper.js')).default
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  customer = await User.create({
    name: 'Dana Visitor',
    email: 'dana@visitor.io',
    password: 'Demo@12345',
    role: 'demo',
    demoExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  })
  customerToken = helper.generateAuthToken(customer)
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const customerLogin = (email, password) => api().post('/v1/auth/customer/login').send({ email, password })
const staffLogin = (email, password) => api().post('/v1/auth/admin/login').send({ email, password })
const CUSTOMER_API = ['/v1/customer/overview', '/v1/customer/inbox', '/v1/customer/inbox/demo-1', '/v1/customer/insights']

describe('each role has its own sign-in', () => {
  test('a customer signs in at the customer door and gets the customer role', async () => {
    const res = await customerLogin('dana@visitor.io', 'Demo@12345')
    assert.equal(res.status, 200, res.body.message)
    assert.equal(res.body.data.user.role, 'demo')
    assert.ok(res.body.data.user.demoExpiresAt > Date.now())
    assert.equal(res.body.data.token, undefined, 'the session is the httpOnly cookie, not JSON')
  })

  test('the staff sign-in refuses a customer, and the customer sign-in refuses admins and agents (right password, wrong door)', async () => {
    const atStaff = await staffLogin('dana@visitor.io', 'Demo@12345')
    assert.equal(atStaff.status, 403)
    assert.equal(atStaff.headers['set-cookie'], undefined, 'no session was started')
    for (const email of ['a@test.io', 'b@test.io', 'admin@test.io']) {
      const res = await customerLogin(email, 'Test@12345')
      assert.ok([401, 403].includes(res.status), email)
      assert.equal(res.headers['set-cookie'], undefined)
    }
    const agent = await customerLogin(fx.users.agentA.email, 'Test@12345')
    assert.equal(agent.status, 403)
    const admin = await customerLogin(fx.users.admin.email, 'Test@12345')
    assert.equal(admin.status, 403)
    // Staff still sign in at their own door.
    assert.equal((await staffLogin(fx.users.admin.email, 'Test@12345')).status, 200)
    assert.equal((await staffLogin(fx.users.agentA.email, 'Test@12345')).status, 200)
  })

  test('a wrong password is the same 401 at both doors, and an expired or suspended customer is refused', async () => {
    assert.equal((await customerLogin('dana@visitor.io', 'Wrong@12345')).status, 401)
    assert.equal((await customerLogin('nobody@visitor.io', 'Demo@12345')).status, 401)
    await User.updateOne({ _id: customer._id }, { $set: { demoExpiresAt: new Date(Date.now() - 1000) } })
    assert.equal((await customerLogin('dana@visitor.io', 'Demo@12345')).status, 403)
    await User.updateOne({ _id: customer._id }, { $set: { demoExpiresAt: new Date(Date.now() + 1000 * 60), status: 'inactive' } })
    assert.equal((await customerLogin('dana@visitor.io', 'Demo@12345')).status, 403)
  })
})

describe('the customer dashboard API', () => {
  test('gives a customer sample data for their own workspace, read-only', async () => {
    for (const path of CUSTOMER_API) {
      const res = await api().get(path).set(as(customerToken))
      assert.equal(res.status, 200, path)
    }
    const overview = (await api().get('/v1/customer/overview').set(as(customerToken))).body.data
    assert.equal(overview.workspace.name, "Dana's demo workspace")
    assert.equal(overview.workspace.sample, true)
    assert.ok(overview.demoExpiresAt > Date.now())
    assert.ok(overview.attention.length > 0)
    const thread = (await api().get('/v1/customer/inbox/demo-1').set(as(customerToken))).body.data
    assert.ok(thread.messages.length > 0)
    assert.equal((await api().get('/v1/customer/inbox/not-a-sample').set(as(customerToken))).status, 404)
  })

  test('shows nothing of the real workspace: no real names, emails or messages', async () => {
    const bodies = []
    for (const path of CUSTOMER_API) bodies.push(JSON.stringify((await api().get(path).set(as(customerToken))).body))
    const everything = bodies.join(' ')
    for (const real of [fx.users.admin.email, fx.users.agentA.email, fx.users.agentB.email, fx.users.admin.name, fx.users.agentA.name]) {
      assert.equal(everything.includes(real), false, `${real} must not appear`)
    }
  })

  test('has no write route at all, and refuses writes from a customer', async () => {
    const routers = (await ctx.load('routes/index.js')).default
    const customerRoutes = []
    const walk = (router) => {
      for (const layer of router.stack ?? []) {
        if (layer.route && layer.route.path.startsWith('/customer')) customerRoutes.push(...Object.keys(layer.route.methods))
        else if (layer.handle?.stack) walk(layer.handle)
      }
    }
    routers.forEach(walk)
    assert.ok(customerRoutes.length >= 4)
    assert.ok(customerRoutes.every((method) => method === 'get'))
    for (const method of ['post', 'put', 'patch', 'delete']) {
      const res = await api()[method]('/v1/customer/overview').set(as(customerToken)).send({})
      assert.ok([403, 404].includes(res.status), method)
    }
  })

  test('is closed to admins and agents (403), to visitors (401) and to an expired customer (401)', async () => {
    for (const path of CUSTOMER_API) {
      assert.equal((await api().get(path).set(as(fx.tokens.admin))).status, 403, `admin ${path}`)
      assert.equal((await api().get(path).set(as(fx.tokens.agentA))).status, 403, `agent ${path}`)
      assert.equal((await api().get(path)).status, 401, `visitor ${path}`)
    }
    await User.updateOne({ _id: customer._id }, { $set: { demoExpiresAt: new Date(Date.now() - 1000) } })
    for (const path of CUSTOMER_API) assert.equal((await api().get(path).set(as(customerToken))).status, 401, `expired ${path}`)
  })
})

describe('a customer cannot reach the real dashboard', () => {
  test('every admin / agent / inbox API answers a customer with 403', async () => {
    const forbidden = [
      ['get', '/v1/conversations/list'],
      ['get', '/v1/contacts/list'],
      ['get', '/v1/team'],
      ['get', '/v1/team/agents'],
      ['post', '/v1/team/invite'],
      ['get', '/v1/campaigns/list'],
      ['get', '/v1/quick-replies'],
      ['get', '/v1/workspace'],
      ['get', '/v1/channels'],
      ['get', '/v1/audit/list'],
      ['post', '/v1/demo-requests/approve'],
      ['get', '/v1/system/metrics'],
    ]
    for (const [method, path] of forbidden) {
      const res = await api()[method](path).set(as(customerToken)).send({})
      assert.equal(res.status, 403, `${method} ${path}`)
    }
  })

  test('a customer may use their own profile and session only', async () => {
    assert.equal((await api().get('/v1/auth/me').set(as(customerToken))).status, 200)
    assert.equal((await api().get('/v1/profile').set(as(customerToken))).status, 200)
    assert.equal((await api().post('/v1/auth/logout').set(as(customerToken)).send({})).status, 200)
  })
})
