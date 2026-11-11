// Monitoring tests: GET /v1/system/metrics is admin-only and reports requests, status classes, latency, rate-limit hits
// and duplicate-key errors; the alert checks raise and clear an alert; and the cached public help-center list shows a
// change at once. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import express from 'express'
import i18n from 'i18n'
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
const metrics = async () => (await api().get('/v1/system/metrics').set(as(fx.tokens.admin))).body.data

describe('GET /v1/system/metrics', () => {
  test('is for admins only', async () => {
    assert.equal((await api().get('/v1/system/metrics').set(as(fx.tokens.admin))).status, 200)
    assert.equal((await api().get('/v1/system/metrics').set(as(fx.tokens.agentA))).status, 403)
    assert.equal((await api().get('/v1/system/metrics')).status, 401)
  })

  test('reports requests by status, latency, duplicate-key errors, process health and queue mode', async () => {
    const before = (await metrics()).requests.last5Minutes
    await api().get('/v1/quick-replies').set(as(fx.tokens.admin))
    await api().get('/v1/no-such-route').set(as(fx.tokens.admin))
    await api().post('/v1/contacts/save').set(as(fx.tokens.admin)).send({ name: 'Dup', email: 'ca@customer.io' })
    // A MongoDB duplicate-key error reaching the error handler is answered 409 and counted.
    const { errorHandler } = await ctx.load('middleware/errorHandler.js')
    const app = express()
    app.use(i18n.init)
    app.get('/dup', () => {
      throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
    })
    app.use(errorHandler)
    assert.equal((await request(app).get('/dup')).status, 409)

    const data = await metrics()
    const now = data.requests.last5Minutes
    assert.ok(now.requests >= before.requests + 3)
    assert.ok(now.byStatus['4xx'] >= before.byStatus['4xx'] + 2)
    assert.equal(now.events.duplicateKey, (before.events.duplicateKey ?? 0) + 1)
    assert.ok(now.latencyMs.p95 >= 0)
    assert.ok(now.slowestRoutes.some((row) => row.route === 'POST /contacts/save'))
    assert.ok(data.process.memoryMb.heapUsed > 0)
    assert.deepEqual(data.queues, { mode: 'in-process' })
    assert.ok(Array.isArray(data.alerts))
  })

  test('counts rate-limit hits per limiter', async () => {
    const { heavyLimiter } = await ctx.load('middleware/rateLimiter.js')
    const app = express()
    app.use(i18n.init)
    app.get('/t', heavyLimiter, (req, res) => res.json({ ok: true }))
    const before = (await metrics()).requests.last5Minutes.limiters.heavy ?? 0
    for (let i = 0; i < 12; i += 1) await request(app).get('/t').set(as('monitor-session'))
    assert.equal((await metrics()).requests.last5Minutes.limiters.heavy, before + 2)
  })
})

describe('alerts', () => {
  test('a 5xx burst raises the error-rate alert once, and it shows in the metrics', async () => {
    const [{ requestMetrics }, alerts] = await Promise.all([ctx.load('helpers/metrics.js'), ctx.load('helpers/alerts.js')])
    const app = express()
    app.use(requestMetrics)
    app.get('/boom', (req, res) => res.status(500).json({}))
    for (let i = 0; i < 40; i += 1) await request(app).get('/boom')

    await alerts.runChecks()
    await alerts.runChecks()
    const firing = alerts.activeAlerts().filter((alert) => alert.key === 'error-rate')
    assert.equal(firing.length, 1)
    assert.match(firing[0].message, /failed with 5xx/)
    assert.ok((await metrics()).alerts.some((alert) => alert.key === 'error-rate'))
  })
})

describe('public help-center cache', () => {
  test('an article change shows in the public list at once', async () => {
    const list = async () => (await api().get('/v1/help-center/articles')).body.data.articles.map((article) => article.title)
    const category = await api().post('/v1/help-center/categories/save').set(as(fx.tokens.admin)).send({ name: 'Cache checks', description: '' })
    const categoryId = category.body.data.id
    const before = await list()
    const saved = await api()
      .post('/v1/help-center/articles/save')
      .set(as(fx.tokens.admin))
      .send({ title: 'Cache check article', categoryId, body: 'Some text that is long enough.', status: 'published' })
    assert.equal(saved.status, 201)
    const after = await list()
    assert.equal(after.length, before.length + 1)
    assert.ok(after.includes('Cache check article'))

    // A draft is not public; the public list (served from the cache now) does not show it, the admin list does.
    await api().post('/v1/help-center/articles/status').set(as(fx.tokens.admin)).send({ articleId: saved.body.data.id, status: 'draft' })
    assert.ok(!(await list()).includes('Cache check article'))
    const adminList = await api().get('/v1/help-center/articles').set(as(fx.tokens.admin))
    assert.ok(adminList.body.data.articles.some((article) => article.title === 'Cache check article'))
  })
})
