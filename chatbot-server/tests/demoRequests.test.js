// REST tests for the demo-access workflow: a visitor asks for a demo (Contact us form), an admin approves or rejects it,
// approval creates a time-limited 'demo' account that must set its password with an emailed code, and nobody else can
// decide a request, create an account or sign in. Also paging / search, duplicates, expiry, revoking and the audit trail.
// Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let DemoRequest
let AuditLog

const DAY = 24 * 60 * 60 * 1000

before(async () => {
  ctx = await startTestServer()
  DemoRequest = (await ctx.load('models/demoRequest.model.js')).default
  AuditLog = (await ctx.load('models/auditLog.model.js')).default
  await DemoRequest.syncIndexes()
  await AuditLog.syncIndexes()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await Promise.all([DemoRequest.deleteMany({}), AuditLog.deleteMany({})])
})

const api = () => request(ctx.baseUrl)
const as = (token) => ({ Authorization: `Bearer ${token}` })
const formFor = (email, extra = {}) => ({ name: 'Priya', email, company: 'Acme', teamSize: '6-15', message: 'Show me the AI agent.', ...extra })
const submit = (email, extra) => api().post('/v1/marketing/demo-request').send(formFor(email, extra))
// Saves an open request straight in the database, the way the service does. The public form allows 20 submissions a minute
// per IP, so only the tests about the form itself go through it.
const seed = (email, extra = {}) => DemoRequest.create({ ...formFor(email), openKey: email, expiresAt: new Date(Date.now() + 30 * DAY), ...extra })
const admin = () => as(fx.tokens.admin)
const decide = (action, id, body = {}) => api().post(`/v1/demo-requests/${action}`).set(admin()).send({ id, ...body })
const stored = (email) => DemoRequest.findOne({ email })
const actionsFor = async (id) => (await AuditLog.find({ target: id }).sort({ createdAt: 1 })).map((entry) => entry.action)

/** Runs `work` with console.log captured, and returns the 6-digit code the server printed for `email` (no SMTP in tests). */
const captureCode = async (email, work) => {
  const lines = []
  const original = console.log
  console.log = (...args) => lines.push(args.join(' '))
  try {
    await work()
  } finally {
    console.log = original
  }
  const line = lines.find((text) => text.includes(email) && /code for/i.test(text))
  return line?.match(/(\d{6})\s*$/)?.[1]
}

/** Approves the request of `email` and sets the demo account's password with the emailed code. Returns { id, password }. */
const approveAndActivate = async (email, password = 'Demo@12345') => {
  const { id } = (await seed(email)).toJSON()
  let approved
  const code = await captureCode(email, async () => {
    approved = await decide('approve', id)
  })
  assert.equal(approved.status, 200, approved.body.message)
  assert.match(code, /^\d{6}$/)
  const reset = await api().post('/v1/auth/reset-password').send({ email, code, password })
  assert.equal(reset.status, 200, reset.body.message)
  return { id, password }
}

// Demo accounts sign in at the customer door (their own sign-in endpoint); the staff sign-in refuses them.
const login = (email, password) => api().post('/v1/auth/customer/login').send({ email, password })

describe('submitting a demo request', () => {
  test('a visitor submits the form; the answer reveals nothing and an admin sees it as new', async () => {
    const sent = await submit('one@acme.io')
    assert.equal(sent.status, 201, sent.body.message)
    assert.deepEqual(sent.body.data, { received: true })

    const list = await api().get('/v1/demo-requests/list').set(admin())
    assert.equal(list.status, 200)
    assert.equal(list.body.data.requests.length, 1)
    assert.equal(list.body.data.requests[0].company, 'Acme')
    assert.equal(list.body.data.requests[0].status, 'new')
    assert.equal(list.body.data.requests[0].openKey, undefined)
    assert.deepEqual(list.body.data.counts, { all: 1, new: 1 })
    assert.deepEqual(await actionsFor(list.body.data.requests[0].id), ['demo_request.created'])
  })

  test('status, role and account fields sent by the visitor are ignored', async () => {
    await submit('sneaky@acme.io', { status: 'approved', role: 'admin', user: fx.users.admin.id, expiresAt: '2099-01-01', reviewedAt: '2026-01-01' })
    const saved = await stored('sneaky@acme.io')
    assert.equal(saved.status, 'new')
    assert.equal(saved.user, undefined)
    assert.equal(saved.reviewedAt, undefined)
    assert.ok(saved.expiresAt.getTime() < Date.now() + 31 * DAY)
    assert.equal(await ctx.models.User.exists({ email: 'sneaky@acme.io' }), null)
    assert.equal((await login('sneaky@acme.io', 'Anything@123')).status, 401)
  })

  test('a repeat is not saved and looks the same: one open request per email, even at the same moment', async () => {
    // Different messages, so the in-flight duplicate guard does not answer 409: the one-open-request rule is what holds here.
    const results = await Promise.all([submit('twin@acme.io', { message: 'First' }), submit('TWIN@acme.io', { message: 'Second' }), submit('twin@acme.io', { message: 'Third' })])
    assert.deepEqual(results.map((res) => res.status), [201, 201, 201])
    assert.deepEqual(results.map((res) => res.body.data), [{ received: true }, { received: true }, { received: true }])
    assert.equal(await DemoRequest.countDocuments({ email: 'twin@acme.io' }), 1)
    const twinId = (await stored('twin@acme.io')).id
    // Repeats show in the history of the request they were held against.
    // (Order is not checked: the three submissions run at the same moment.)
    assert.deepEqual((await actionsFor(twinId)).sort(), ['demo_request.created', 'demo_request.duplicate_ignored', 'demo_request.duplicate_ignored'])
    const entries = await AuditLog.find({ targetLabel: 'twin@acme.io' })
    assert.equal(entries.filter((entry) => entry.action === 'demo_request.created').length, 1)
    assert.equal(entries.filter((entry) => entry.action === 'demo_request.duplicate_ignored').length, 2)
  })

  test('an email that already has an account cannot open a request', async () => {
    assert.equal((await submit('a@test.io')).status, 201)
    assert.equal(await DemoRequest.countDocuments({ email: 'a@test.io' }), 0)
    const [entry] = await AuditLog.find({ targetLabel: 'a@test.io' })
    assert.equal(entry.meta.reason, 'account_exists')
  })
})

describe('listing', () => {
  test('is admin only', async () => {
    assert.equal((await api().get('/v1/demo-requests/list')).status, 401)
    for (const token of [fx.tokens.agentA, fx.tokens.publicUser]) {
      assert.equal((await api().get('/v1/demo-requests/list').set(as(token))).status, 403)
    }
  })

  test('is paged newest first and filtered by status and search on the server', async () => {
    const base = Date.now()
    await DemoRequest.insertMany(
      Array.from({ length: 5 }, (_, index) => ({
        ...formFor(`p${index}@acme.io`),
        company: index === 2 ? 'Globex' : 'Acme',
        status: index % 2 ? 'contacted' : 'new',
        createdAt: new Date(base - index * 1000),
        expiresAt: new Date(base + 10 * DAY),
      })),
    )
    const get = (query) => api().get('/v1/demo-requests/list').query(query).set(admin())

    const first = await get({ limit: 2 })
    assert.equal(first.status, 200)
    assert.deepEqual(first.body.data.requests.map((item) => item.email), ['p0@acme.io', 'p1@acme.io'])
    assert.deepEqual(first.body.data.counts, { all: 5, new: 3 })
    assert.equal(first.body.data.hasMore, true)

    const second = await get({ limit: 2, before: first.body.data.nextCursor })
    assert.deepEqual(second.body.data.requests.map((item) => item.email), ['p2@acme.io', 'p3@acme.io'])
    assert.equal(second.body.data.counts, undefined)

    assert.deepEqual((await get({ status: 'contacted' })).body.data.requests.map((item) => item.email), ['p1@acme.io', 'p3@acme.io'])
    assert.deepEqual((await get({ q: 'globex' })).body.data.requests.map((item) => item.email), ['p2@acme.io'])

    assert.equal((await get({ status: 'done' })).status, 400)
    assert.equal((await get({ before: 'not-a-cursor' })).status, 400)
    assert.equal((await get({ limit: 500 })).status, 400)
  })
})

describe('approving', () => {
  test('creates a demo account that cannot sign in until the emailed code sets a password', async () => {
    const { id } = (await seed('demo@acme.io')).toJSON()
    let approved
    const code = await captureCode('demo@acme.io', async () => {
      approved = await decide('approve', id)
    })
    assert.equal(approved.status, 200, approved.body.message)
    assert.equal(approved.body.data.status, 'approved')
    assert.equal(approved.body.data.account.status, 'active')
    assert.match(code, /^\d{6}$/)

    const account = await ctx.models.User.findOne({ email: 'demo@acme.io' }).select('+password +resetCode +resetCodeExpires')
    assert.equal(account.role, 'demo')
    assert.equal(account.status, 'active')
    assert.ok(Math.abs(account.demoExpiresAt.getTime() - (Date.now() + 14 * DAY)) < 60 * 1000)
    // The setup code lasts 72 hours, and only its hash is stored.
    assert.ok(Math.abs(account.resetCodeExpires.getTime() - (Date.now() + 72 * 60 * 60 * 1000)) < 60 * 1000)
    assert.notEqual(account.resetCode, code)
    assert.equal((await stored('demo@acme.io')).openKey, undefined)

    // No password is known yet: guessing, the old fixture password and an empty one all fail.
    for (const password of ['Test@12345', 'Demo@12345', code]) assert.equal((await login('demo@acme.io', password)).status, 401)

    // A wrong code does not work; the right one sets the password.
    const wrong = await api().post('/v1/auth/reset-password').send({ email: 'demo@acme.io', code: code === '000000' ? '111111' : '000000', password: 'Demo@12345' })
    assert.equal(wrong.status, 400)
    assert.equal((await api().post('/v1/auth/reset-password').send({ email: 'demo@acme.io', code, password: 'Demo@12345' })).status, 200)

    const signedIn = await login('demo@acme.io', 'Demo@12345')
    assert.equal(signedIn.status, 200, signedIn.body.message)
    assert.equal(signedIn.body.data.user.role, 'demo')
    assert.ok(signedIn.body.data.user.demoExpiresAt > Date.now())
    assert.deepEqual(await actionsFor(id), ['demo_request.approved'])
    const trail = await AuditLog.find({ targetLabel: 'demo@acme.io' }).sort({ createdAt: 1 })
    // The three password guesses before the code was used are recorded as failed sign-ins of this account, then the reset.
    assert.deepEqual(trail.map((entry) => entry.action), [
      'demo_request.approved',
      'demo_account.created',
      'auth.login_failed',
      'auth.login_failed',
      'auth.login_failed',
      'auth.password_reset',
      'demo_account.login',
    ])
    assert.equal(String(trail[0].actor), String(fx.users.admin._id))
  })

  test('the demo account reaches its own profile and nothing of the workspace', async () => {
    await approveAndActivate('limited@acme.io')
    const token = ctx.sessionToken(await login('limited@acme.io', 'Demo@12345'))
    assert.equal((await api().get('/v1/auth/me').set(as(token))).status, 200)
    assert.equal((await api().get('/v1/profile').set(as(token))).status, 200)
    for (const path of ['/v1/conversations/list', '/v1/contacts/list', '/v1/team', '/v1/team/agents', '/v1/campaigns/list', '/v1/demo-requests/list', '/v1/quick-replies', '/v1/workspace', '/v1/reports/overview?from=2026-01-01&to=2026-01-02&tzOffset=0', '/v1/system/metrics']) {
      assert.equal((await api().get(path).set(as(token))).status, 403, path)
    }
    // Not a teammate: never listed or assignable.
    const team = await api().get('/v1/team').set(as(fx.tokens.agentA))
    assert.ok(!team.body.data.some((member) => member.email === 'limited@acme.io'))
  })

  test('only an admin can decide: visitors, agents and demo accounts get 401 / 403 and nothing changes', async () => {
    const { id } = (await seed('guard@acme.io')).toJSON()
    const { id: otherId } = await approveAndActivate('other@acme.io')
    const demoToken = ctx.sessionToken(await login('other@acme.io', 'Demo@12345'))
    for (const action of ['approve', 'reject', 'revoke', 'history']) {
      assert.equal((await api().post(`/v1/demo-requests/${action}`).send({ id })).status, 401, action)
      for (const token of [fx.tokens.agentA, fx.tokens.publicUser, demoToken]) {
        assert.equal((await api().post(`/v1/demo-requests/${action}`).set(as(token)).send({ id })).status, 403, action)
      }
    }
    assert.equal((await stored('guard@acme.io')).status, 'new')
    assert.equal(await ctx.models.User.exists({ email: 'guard@acme.io' }), null)
    assert.equal((await DemoRequest.findById(otherId)).status, 'approved')
  })

  test('two admins approving at the same moment create one account', async () => {
    const { id } = (await seed('race@acme.io')).toJSON()
    const results = await Promise.all([decide('approve', id), decide('approve', id), decide('approve', id)])
    const statuses = results.map((res) => res.status).sort()
    assert.equal(statuses.filter((status) => status === 200).length, 1, JSON.stringify(results.map((res) => res.body)))
    assert.ok(statuses.every((status) => status === 200 || status === 409), statuses.join())
    assert.equal(await ctx.models.User.countDocuments({ email: 'race@acme.io' }), 1)
    assert.equal(await AuditLog.countDocuments({ action: 'demo_account.created', targetLabel: 'race@acme.io' }), 1)
    assert.equal((await decide('approve', id)).status, 409)
  })

  test('an email that already has an account cannot be approved, and the request stays open', async () => {
    await DemoRequest.create({ ...formFor('taken@acme.io'), openKey: 'taken@acme.io', expiresAt: new Date(Date.now() + DAY) })
    await ctx.models.User.create({ name: 'Taken', email: 'taken@acme.io', password: 'Test@12345', role: 'agent' })
    const { id } = (await stored('taken@acme.io')).toJSON()
    assert.equal((await decide('approve', id)).status, 409)
    assert.equal((await DemoRequest.findById(id)).status, 'new')
    assert.equal((await ctx.models.User.findOne({ email: 'taken@acme.io' })).role, 'agent')
  })

  test('if the email cannot be sent nothing is half-approved: no account, and the request is open again', async () => {
    const { id } = (await seed('mailfail@acme.io')).toJSON()
    // Pretend mail is set up, so the code is really sent; the empty SMTP host makes that fail.
    const original = ctx.helper.isEmailConfigured
    ctx.helper.isEmailConfigured = () => true
    const silence = console.error
    console.error = () => {}
    let res
    try {
      res = await decide('approve', id)
    } finally {
      ctx.helper.isEmailConfigured = original
      console.error = silence
    }
    assert.ok(res.status >= 500, `${res.status} ${res.body.message}`)
    assert.equal(await ctx.models.User.exists({ email: 'mailfail@acme.io' }), null)
    const after = await DemoRequest.findById(id)
    assert.equal(after.status, 'new')
    assert.equal(after.user, undefined)
    assert.equal(after.openKey, 'mailfail@acme.io')
    // It can be approved again once mail works.
    assert.equal((await decide('approve', id)).status, 200)
  })
})

describe('rejecting', () => {
  test('creates no account, keeps the reason for admins and blocks a new request for 30 days', async () => {
    const { id } = (await seed('no@acme.io')).toJSON()
    const rejected = await decide('reject', id, { reason: 'Not a fit right now' })
    assert.equal(rejected.status, 200, rejected.body.message)
    assert.equal(rejected.body.data.status, 'rejected')
    assert.equal(rejected.body.data.reviewNote, 'Not a fit right now')
    assert.equal(await ctx.models.User.exists({ email: 'no@acme.io' }), null)
    assert.equal((await login('no@acme.io', 'Demo@12345')).status, 401)

    // The same email cannot try again straight away, and cannot approve a closed request.
    assert.equal((await submit('no@acme.io')).status, 201)
    assert.equal(await DemoRequest.countDocuments({ email: 'no@acme.io' }), 1)
    assert.equal((await decide('approve', id)).status, 409)
    assert.equal((await decide('reject', id)).status, 409)
    assert.equal((await api().post('/v1/demo-requests/status').set(admin()).send({ id, status: 'new' })).status, 409)

    // After the cooldown a new request is accepted.
    await DemoRequest.updateOne({ _id: id }, { reviewedAt: new Date(Date.now() - 31 * DAY) })
    assert.equal((await submit('no@acme.io', { message: 'Trying again after a month' })).status, 201)
    assert.equal(await DemoRequest.countDocuments({ email: 'no@acme.io' }), 2)
    assert.deepEqual(await actionsFor(id), ['demo_request.rejected'])
  })

  test('the reason is checked', async () => {
    const { id } = (await seed('long@acme.io')).toJSON()
    assert.equal((await decide('reject', id, { reason: 'x'.repeat(301) })).status, 400)
    assert.equal((await decide('reject', '0'.repeat(24))).status, 404)
    assert.equal((await decide('reject', 'nope')).status, 400)
  })
})

describe('expiry', () => {
  test('an open request nobody decided expires and can no longer be approved; the email may ask again', async () => {
    await DemoRequest.create({ ...formFor('late@acme.io'), openKey: 'late@acme.io', expiresAt: new Date(Date.now() - 1000) })
    const { id } = (await stored('late@acme.io')).toJSON()
    assert.equal((await decide('approve', id)).status, 410)
    const after = await DemoRequest.findById(id)
    assert.equal(after.status, 'expired')
    assert.equal(after.openKey, undefined)
    assert.equal(await ctx.models.User.exists({ email: 'late@acme.io' }), null)

    assert.equal((await submit('late@acme.io')).status, 201)
    assert.equal(await DemoRequest.countDocuments({ email: 'late@acme.io' }), 2)
    assert.equal((await DemoRequest.findOne({ email: 'late@acme.io', status: 'new' })).status, 'new')
    assert.ok((await actionsFor(id)).includes('demo_request.expired'))
  })

  test('a request saved before expiry existed expires by its age, and the list shows it as expired', async () => {
    await DemoRequest.collection.insertOne({ ...formFor('old@acme.io'), status: 'new', createdAt: new Date(Date.now() - 40 * DAY), updatedAt: new Date() })
    const list = await api().get('/v1/demo-requests/list').query({ status: 'expired' }).set(admin())
    assert.deepEqual(list.body.data.requests.map((item) => item.email), ['old@acme.io'])
  })

  test('a demo account stops working when its access ends, even with a valid token', async () => {
    const { id } = await approveAndActivate('timed@acme.io')
    const signedIn = await login('timed@acme.io', 'Demo@12345')
    const token = ctx.sessionToken(signedIn)
    assert.equal((await api().get('/v1/auth/me').set(as(token))).status, 200)

    await ctx.models.User.updateOne({ email: 'timed@acme.io' }, { demoExpiresAt: new Date(Date.now() - 1000) })
    assert.equal((await api().get('/v1/auth/me').set(as(token))).status, 401)
    const again = await login('timed@acme.io', 'Demo@12345')
    assert.equal(again.status, 403)
    assert.equal(again.body.message, 'Your demo access has ended. Request a new demo to continue.')
    assert.ok((await actionsFor(id)).length > 0)
    assert.equal(await AuditLog.countDocuments({ action: 'demo_account.login_denied', targetLabel: 'timed@acme.io' }), 1)
  })

  test('a demo account with no end date never works', async () => {
    await approveAndActivate('nodate@acme.io')
    await ctx.models.User.updateOne({ email: 'nodate@acme.io' }, { $unset: { demoExpiresAt: 1 } })
    assert.equal((await login('nodate@acme.io', 'Demo@12345')).status, 403)
  })
})

describe('revoking', () => {
  test('ends the access at once, for sessions already open too', async () => {
    const { id } = await approveAndActivate('revoke@acme.io')
    const token = ctx.sessionToken(await login('revoke@acme.io', 'Demo@12345'))
    assert.equal((await api().get('/v1/auth/me').set(as(token))).status, 200)

    const revoked = await decide('revoke', id)
    assert.equal(revoked.status, 200, revoked.body.message)
    assert.equal(revoked.body.data.status, 'revoked')
    assert.equal(revoked.body.data.account.status, 'inactive')
    assert.equal((await api().get('/v1/auth/me').set(as(token))).status, 401)
    assert.equal((await login('revoke@acme.io', 'Demo@12345')).status, 403)
    assert.equal((await decide('revoke', id)).status, 409)
    assert.ok((await actionsFor(id)).includes('demo_request.revoked'))
  })

  test('only an approved request can be revoked, and an agent account is never touched', async () => {
    const { id } = (await seed('open@acme.io')).toJSON()
    assert.equal((await decide('revoke', id)).status, 409)
    assert.equal((await decide('revoke', '0'.repeat(24))).status, 404)
    // A request pointing at a staff account (bad data) must not deactivate it.
    await DemoRequest.updateOne({ _id: id }, { status: 'approved', user: fx.users.agentA._id })
    assert.equal((await decide('revoke', id)).status, 200)
    assert.equal((await ctx.models.User.findById(fx.users.agentA._id)).status, 'active')
  })
})

describe('handling and history', () => {
  test('moves an open request between new and contacted, rejects bad input, shows its trail, then deletes it', async () => {
    const { id } = (await seed('three@acme.io')).toJSON()
    const marked = await api().post('/v1/demo-requests/status').set(admin()).send({ id, status: 'contacted' })
    assert.equal(marked.status, 200)
    assert.equal(marked.body.data.status, 'contacted')
    // Approving and rejecting have their own routes: the status route refuses them.
    for (const status of ['approved', 'rejected', 'done']) {
      assert.equal((await api().post('/v1/demo-requests/status').set(admin()).send({ id, status })).status, 400, status)
    }
    assert.equal((await api().post('/v1/demo-requests/status').set(admin()).send({ id: '0'.repeat(24), status: 'new' })).status, 404)
    // A contacted request can still be decided.
    assert.equal((await decide('reject', id)).status, 200)

    const history = await api().post('/v1/demo-requests/history').set(admin()).send({ id })
    assert.equal(history.status, 200)
    assert.deepEqual(history.body.data.entries.map((entry) => entry.action), ['demo_request.rejected', 'demo_request.status_changed'])
    assert.equal(history.body.data.entries[0].actorLabel, 'admin@test.io')
    assert.equal((await api().post('/v1/demo-requests/history').set(admin()).send({ id: '0'.repeat(24) })).status, 404)

    assert.equal((await api().post('/v1/demo-requests/delete').set(admin()).send({ id })).status, 200)
    assert.equal(await DemoRequest.countDocuments(), 0)
    assert.ok((await AuditLog.find({ action: 'demo_request.deleted' })).length === 1)
  })

  test('only admins read or change them', async () => {
    const { id } = (await seed('two@acme.io')).toJSON()
    assert.equal((await api().get('/v1/demo-requests/list')).status, 401)
    for (const token of [fx.tokens.agentA, fx.tokens.publicUser]) {
      assert.equal((await api().get('/v1/demo-requests/list').set(as(token))).status, 403)
      assert.equal((await api().post('/v1/demo-requests/status').set(as(token)).send({ id, status: 'contacted' })).status, 403)
      assert.equal((await api().post('/v1/demo-requests/delete').set(as(token)).send({ id })).status, 403)
    }
    assert.equal((await DemoRequest.findById(id)).status, 'new')
  })
})
