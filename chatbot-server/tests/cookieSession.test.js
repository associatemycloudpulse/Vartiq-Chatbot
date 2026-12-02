// Tests for the browser sign-in cookie: sign-in sets an httpOnly cookie the API and the socket accept, requests that
// change data and rely on the cookie must come from our own page (CSRF guard), and sign-out removes it. API clients that
// send "Authorization: Bearer" keep working unchanged. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { io as connect } from 'socket.io-client'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
const sockets = []

before(async () => {
  ctx = await startTestServer()
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
})
afterEach(() => {
  while (sockets.length) sockets.pop().disconnect()
})

const api = () => request(ctx.baseUrl)
const PASSWORD = 'Test@12345'
const ORIGIN = 'http://localhost:5173'
const AJAX = { 'X-Requested-With': 'XMLHttpRequest', Origin: ORIGIN }

/** Signs in and returns the Set-Cookie line and the "name=value" part to send back. */
const signIn = async (email = 'a@test.io') => {
  const res = await api().post('/v1/auth/admin/login').set(AJAX).send({ email, password: PASSWORD })
  assert.equal(res.status, 200, res.body.message)
  const line = res.headers['set-cookie']?.find((cookie) => cookie.startsWith('chatbot_session='))
  assert.ok(line, 'sign-in sets the cookie')
  return { line, cookie: line.split(';')[0], body: res.body.data, token: ctx.sessionToken(res) }
}
const send = (cookie, headers, text = 'Hello') =>
  api().post('/v1/conversations/send-message').set('Cookie', cookie).set(headers).send({ conversationId: fx.ids.ofA, text })

describe('sign-in cookie', () => {
  test('is httpOnly, scoped to the whole API and lasts as long as the access token', async () => {
    const { line, body } = await signIn()
    assert.match(line, /; HttpOnly/i)
    assert.match(line, /; SameSite=Lax/i)
    assert.match(line, /; Path=\//)
    assert.doesNotMatch(line, /; Secure/i, 'plain http is fine outside production')
    const maxAge = Number(/Max-Age=(\d+)/i.exec(line)?.[1])
    assert.ok(maxAge > 10 * 60 && maxAge <= 15 * 60, `Max-Age ${maxAge} follows the 15-minute agent access token (the refresh cookie lasts the week)`)
    assert.equal(body.token, undefined, 'the token is only in the cookie, never in the JSON')
  })

  test('a failed sign-in sets no cookie', async () => {
    const res = await api().post('/v1/auth/admin/login').set(AJAX).send({ email: 'a@test.io', password: 'Wrong@12345' })
    assert.equal(res.status, 401)
    assert.equal(res.headers['set-cookie'], undefined)
  })

  test('is accepted instead of an Authorization header', async () => {
    const { cookie } = await signIn()
    const me = await api().get('/v1/auth/me').set('Cookie', cookie)
    assert.equal(me.status, 200, me.body.message)
    assert.equal(me.body.data.user.email, 'a@test.io')
    assert.equal((await api().get('/v1/conversations/list').set('Cookie', cookie)).status, 200)
  })

  test('an invalid cookie, a missing one and a deactivated account are all 401', async () => {
    assert.equal((await api().get('/v1/auth/me').set('Cookie', 'chatbot_session=garbage')).status, 401)
    assert.equal((await api().get('/v1/auth/me')).status, 401)
    const { cookie } = await signIn()
    await ctx.models.User.updateOne({ _id: fx.users.agentA._id }, { status: 'inactive' })
    assert.equal((await api().get('/v1/auth/me').set('Cookie', cookie)).status, 401)
  })

  test('sign-out removes it', async () => {
    const { cookie } = await signIn()
    const res = await api().post('/v1/auth/logout').set('Cookie', cookie).set(AJAX)
    assert.equal(res.status, 200, res.body.message)
    const cleared = res.headers['set-cookie']?.find((line) => line.startsWith('chatbot_session='))
    assert.ok(cleared, 'logout answers with a Set-Cookie')
    assert.match(cleared, /^chatbot_session=;/)
    assert.match(cleared, /Expires=Thu, 01 Jan 1970/i)
  })

  test('a request that carries the same token as a Bearer header works too (tests, scripts)', async () => {
    const { token } = await signIn()
    const res = await api().post('/v1/conversations/send-message').set('Authorization', `Bearer ${token}`).send({ conversationId: fx.ids.ofA, text: 'From an API client' })
    assert.equal(res.status, 201, res.body.message)
  })
})

describe('request forgery guard', () => {
  test('a cookie request that changes data and comes from our page works', async () => {
    const { cookie } = await signIn()
    const res = await send(cookie, AJAX)
    assert.equal(res.status, 201, res.body.message)
  })

  test('without the app header it is refused and nothing is saved', async () => {
    const { cookie } = await signIn()
    const res = await send(cookie, { Origin: ORIGIN }, 'forged')
    assert.equal(res.status, 403)
    assert.equal(res.body.message, 'This request did not come from the Vartiq app, so it was blocked.')
    assert.equal(await ctx.models.Message.countDocuments({ text: 'forged' }), 0)
  })

  test('from a page on another site it is refused, even with the header', async () => {
    const { cookie } = await signIn()
    const res = await send(cookie, { 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://evil.example' }, 'cross-site')
    assert.equal(res.status, 403)
    assert.equal(await ctx.models.Message.countDocuments({ text: 'cross-site' }), 0)
  })

  test('reading data needs no header, and a Bearer request is never checked', async () => {
    const { cookie, token } = await signIn()
    assert.equal((await api().get('/v1/conversations/list').set('Cookie', cookie)).status, 200)
    const res = await send(cookie, { Authorization: `Bearer ${token}`, Origin: 'https://evil.example' }, 'bearer')
    assert.equal(res.status, 201, 'a forged page cannot add an Authorization header')
  })

  test('requests without any cookie are not affected (sign-in, public chat widget)', async () => {
    const res = await api().post('/v1/widget/chat/start').send({ name: 'Nia', email: 'nia@customer.io', text: 'Hi' })
    assert.equal(res.status, 201, res.body.message)
  })
})

describe('socket with the cookie', () => {
  const open = (options) =>
    new Promise((resolve, reject) => {
      const socket = connect(ctx.baseUrl, { transports: ['websocket'], reconnection: false, forceNew: true, ...options })
      sockets.push(socket)
      socket.once('connect', () => resolve(socket))
      socket.once('connect_error', reject)
    })

  test('an agent connects with the cookie only, and a bad cookie is refused', async () => {
    const { cookie } = await signIn()
    const socket = await open({ extraHeaders: { cookie, origin: ORIGIN } })
    const ack = await new Promise((resolve) => socket.emit('conversation:join', fx.ids.ofA, resolve))
    assert.deepEqual(ack, { ok: true })
    await assert.rejects(open({ extraHeaders: { cookie: 'chatbot_session=garbage', origin: ORIGIN } }))
    await assert.rejects(open({}))
  })

  test('inbox actions over a cookie socket are authorised with the same cookie', async () => {
    const { cookie } = await signIn()
    const socket = await open({ extraHeaders: { cookie, origin: ORIGIN } })
    const ack = await new Promise((resolve) => socket.emit('conversation:send-message', { conversationId: fx.ids.ofA, text: 'Over the socket' }, resolve))
    assert.equal(ack.ok, true, ack.message)
    assert.equal(ack.data.message.author, 'You')
  })
})
