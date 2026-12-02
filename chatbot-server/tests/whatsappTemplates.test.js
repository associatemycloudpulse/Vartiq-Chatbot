// Tests for the WhatsApp message templates (Settings → Inboxes → WhatsApp → Templates): Meta's body rules, what is sent to Meta
// and how its answer is read, and the admin-only endpoints that create, list, sync and delete templates. Meta is replaced by
// stubs on helpers/whatsapp.js (and on fetch for the paging check), so no network is used. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { buildMetaTemplate, checkTemplateBody, fillTemplate, readMetaTemplate, variableCount } from '../helpers/whatsappTemplate.js'
import { startTestServer } from './helpers/testServer.js'

describe('template body rules (helpers/whatsappTemplate.js)', () => {
  test('a plain text body needs no samples', () => {
    assert.equal(checkTemplateBody('Your order has shipped.'), null)
    assert.equal(variableCount('Your order has shipped.'), 0)
  })

  test('numbered variables need one sample value each, and a repeated variable counts once', () => {
    assert.equal(checkTemplateBody('Hi {{1}}, order {{2}} is on its way.', ['Asha', '4521']), null)
    assert.equal(checkTemplateBody('Hi {{1}}, thanks {{1}}!', ['Asha']), null)
    assert.equal(variableCount('Hi {{1}}, order {{2}} and {{1}} again.'), 2)
    assert.match(checkTemplateBody('Hi {{1}}, order {{2}} is on its way.', ['Asha']), /sample value for each of the 2/)
    assert.match(checkTemplateBody('Hi there', ['Asha']), /no variables/)
  })

  test('refuses named variables, stray braces, gaps in the numbering and too many variables', () => {
    assert.match(checkTemplateBody('Hi {{name}}, welcome.', ['Asha']), /numbered variables/)
    assert.match(checkTemplateBody('Hi {{1}, welcome.', ['Asha']), /must look like/)
    assert.match(checkTemplateBody('Hi {{1}}, order {{3}} shipped.', ['a', 'b']), /without skipping/)
    const many = Array.from({ length: 11 }, (_, i) => `x {{${i + 1}}}`).join(' ') + ' end'
    assert.match(checkTemplateBody(many, Array(11).fill('v')), /at most 10/)
  })

  test('refuses a message that starts or ends with a variable', () => {
    assert.match(checkTemplateBody('{{1}}, your order shipped.', ['Asha']), /start or end/)
    assert.match(checkTemplateBody('Your order shipped, {{1}}', ['Asha']), /start or end/)
  })

  test('refuses empty or very long sample values', () => {
    assert.match(checkTemplateBody('Hi {{1}}, welcome.', ['  ']), /filled in/)
    assert.match(checkTemplateBody('Hi {{1}}, welcome.', ['x'.repeat(101)]), /at most 100/)
  })

  test('fills a template with values and leaves a missing one as it is', () => {
    assert.equal(fillTemplate('Hi {{1}}, order {{2}}.', ['Asha', '4521']), 'Hi Asha, order 4521.')
    assert.equal(fillTemplate('Hi {{1}}, order {{2}}.', ['Asha']), 'Hi Asha, order {{2}}.')
  })

  test('builds the request Meta expects, with the samples and the footer', () => {
    assert.deepEqual(buildMetaTemplate({ name: 'order_shipped', language: 'en', category: 'UTILITY', body: 'Hi {{1}}, it shipped.', footer: 'Vartiq', examples: ['Asha'] }), {
      name: 'order_shipped',
      language: 'en',
      category: 'UTILITY',
      components: [
        { type: 'BODY', text: 'Hi {{1}}, it shipped.', example: { body_text: [['Asha']] } },
        { type: 'FOOTER', text: 'Vartiq' },
      ],
    })
    assert.deepEqual(buildMetaTemplate({ name: 'hello', language: 'en', category: 'MARKETING', body: 'Hello!', footer: '', examples: [] }).components, [{ type: 'BODY', text: 'Hello!' }])
  })

  test('reads a template of Meta\'s list, and flags one with a header or buttons as not sendable from the inbox', () => {
    const plain = readMetaTemplate({
      id: '111',
      name: 'order_shipped',
      language: 'en',
      category: 'UTILITY',
      status: 'APPROVED',
      rejected_reason: 'NONE',
      components: [{ type: 'BODY', text: 'Hi {{1}}.', example: { body_text: [['Asha']] } }, { type: 'FOOTER', text: 'Vartiq' }],
    })
    assert.deepEqual(plain, {
      name: 'order_shipped',
      language: 'en',
      category: 'UTILITY',
      status: 'APPROVED',
      metaTemplateId: '111',
      rejectionReason: null,
      body: 'Hi {{1}}.',
      footer: 'Vartiq',
      examples: ['Asha'],
      supported: true,
    })
    const rejected = readMetaTemplate({ id: '2', name: 'promo', language: 'en', category: 'MARKETING', status: 'REJECTED', rejected_reason: 'INVALID_FORMAT', components: [{ type: 'BODY', text: 'Sale!' }] })
    assert.equal(rejected.rejectionReason, 'INVALID_FORMAT')
    assert.equal(readMetaTemplate({ name: 'x', language: 'en', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Look' }] }).supported, false)
    assert.equal(readMetaTemplate({ name: 'x', language: 'en', components: [{ type: 'BODY', text: 'Pick' }, { type: 'BUTTONS', buttons: [] }] }).supported, false)
  })
})

describe('WhatsApp template endpoints', () => {
  let ctx
  let fx
  let Channel
  let Template
  let whatsapp
  let calls
  let realListTemplates
  const realFetch = globalThis.fetch

  before(async () => {
    ctx = await startTestServer()
    ;({ default: Channel } = await ctx.load('models/channel.model.js'))
    ;({ default: Template } = await ctx.load('models/whatsappTemplate.model.js'))
    ;({ default: whatsapp } = await ctx.load('helpers/whatsapp.js'))
    realListTemplates = whatsapp.listTemplates
  })
  after(async () => {
    await ctx?.stop()
  })
  afterEach(() => {
    globalThis.fetch = realFetch
  })
  beforeEach(async () => {
    fx = await ctx.reset()
    await Template.deleteMany({})
    await Channel.create({ type: 'whatsapp', verifyToken: 'vt', phoneNumberId: 'PN1', wabaId: 'WABA1', appSecret: 's', pageAccessToken: 'watoken' })
    calls = []
    whatsapp.createTemplate = async (...args) => {
      calls.push(['create', ...args])
      return { id: 'meta-1', status: 'PENDING', category: 'UTILITY' }
    }
    whatsapp.listTemplates = async (...args) => {
      calls.push(['list', ...args])
      return []
    }
    whatsapp.deleteTemplate = async (...args) => {
      calls.push(['delete', ...args])
      return { success: true }
    }
  })

  const api = () => request(ctx.baseUrl)
  const as = (token) => ({ Authorization: `Bearer ${token}` })
  const create = (body, token = fx.tokens.admin) => api().post('/v1/channels/whatsapp/templates').set(as(token)).send(body)
  const TEMPLATE = { name: 'order_shipped', language: 'en', category: 'UTILITY', body: 'Hi {{1}}, your order {{2}} has shipped.', footer: 'Vartiq', examples: ['Asha', '4521'] }

  describe('access', () => {
    const ENDPOINTS = [
      ['get', '/v1/channels/whatsapp/templates'],
      ['post', '/v1/channels/whatsapp/templates'],
      ['post', '/v1/channels/whatsapp/templates/sync'],
      ['post', '/v1/channels/whatsapp/templates/64b7f0f0f0f0f0f0f0f0f0f0/delete'],
    ]
    for (const [method, path] of ENDPOINTS) {
      test(`${method.toUpperCase()} ${path}: admin only`, async () => {
        assert.equal((await api()[method](path).send({})).status, 401)
        assert.equal((await api()[method](path).set(as(fx.tokens.agentA)).send({})).status, 403)
        assert.equal((await api()[method](path).set(as(fx.tokens.publicUser)).send({})).status, 403)
        const admin = await api()[method](path).set(as(fx.tokens.admin)).send({})
        assert.ok(![401, 403].includes(admin.status), `admin got ${admin.status}`)
      })
    }

    test('nothing works while no WhatsApp number is connected', async () => {
      await Channel.updateOne({ type: 'whatsapp' }, { wabaId: null, pageAccessToken: null })
      assert.equal((await create(TEMPLATE)).status, 409)
      assert.equal((await api().post('/v1/channels/whatsapp/templates/sync').set(as(fx.tokens.admin))).status, 409)
      assert.equal(calls.length, 0, 'Meta is not called')
    })
  })

  describe('create', () => {
    test('sends the template to Meta for approval with the account token and saves it as pending', async () => {
      const res = await create(TEMPLATE)
      assert.equal(res.status, 201, res.body.message)
      assert.equal(res.body.data.status, 'PENDING')
      assert.equal(res.body.data.createdBy, 'Admin')
      assert.equal(res.body.data.metaTemplateId, 'meta-1')
      assert.deepEqual(calls, [['create', 'WABA1', TEMPLATE, 'watoken']])
      assert.equal(await Template.countDocuments({ name: 'order_shipped', language: 'en' }), 1)
    })

    test('the same name in another language is a different template, the same name and language is refused before Meta is asked', async () => {
      assert.equal((await create(TEMPLATE)).status, 201)
      assert.equal((await create({ ...TEMPLATE, language: 'hi' })).status, 201)
      await new Promise((resolve) => setTimeout(resolve, 1100)) // the duplicate-submit guard
      const again = await create(TEMPLATE)
      assert.equal(again.status, 409)
      assert.match(again.body.message, /already exists/)
      assert.equal(calls.filter(([kind]) => kind === 'create').length, 2)
    })

    test('shows Meta\'s own reason when it refuses the template and saves nothing', async () => {
      whatsapp.createTemplate = async () => {
        throw Object.assign(new Error('Invalid parameter'), { code: 100, userMessage: 'Your template has too many variables for its length.' })
      }
      const res = await create({ ...TEMPLATE, name: 'too_many' })
      assert.equal(res.status, 400)
      assert.equal(res.body.message, 'Meta did not accept the template: Your template has too many variables for its length.')
      assert.equal(await Template.countDocuments({}), 0)
    })

    test('refuses a template that breaks Meta\'s rules before calling Meta', async () => {
      const bad = [
        [{ name: 'Order Shipped' }, /lower-case letters, digits and underscores/],
        [{ name: 'x', language: 'english' }, /Language must be a code/],
        [{ name: 'a1', category: 'AUTHENTICATION' }, /must be one of/],
        [{ name: 'a2', body: '{{1}} shipped your order', examples: ['Asha'] }, /start or end/],
        [{ name: 'a3', examples: ['Asha'] }, /sample value for each of the 2/],
        [{ name: 'a4', body: '' }, /required|Message/],
        [{ name: 'a5', footer: 'x'.repeat(61) }, /Footer/],
      ]
      for (const [change, message] of bad) {
        const res = await create({ ...TEMPLATE, ...change })
        assert.equal(res.status, 400, JSON.stringify(change))
        assert.match(res.body.message, message, JSON.stringify(change))
      }
      assert.equal(calls.length, 0)
      assert.equal(await Template.countDocuments({}), 0)
    })
  })

  describe('sync', () => {
    const remote = (change = {}) => ({
      id: 'm1',
      name: 'order_shipped',
      language: 'en',
      category: 'UTILITY',
      status: 'APPROVED',
      components: [{ type: 'BODY', text: 'Hi {{1}}, it shipped.', example: { body_text: [['Asha']] } }],
      ...change,
    })

    test('updates the review state of a pending template and adds templates made at Meta', async () => {
      await create({ ...TEMPLATE, body: 'Hi {{1}}, it shipped.', examples: ['Asha'] })
      whatsapp.listTemplates = async () => [
        remote(),
        remote({ id: 'm2', name: 'promo', status: 'REJECTED', rejected_reason: 'INVALID_FORMAT', components: [{ type: 'BODY', text: 'Big sale!' }] }),
        remote({ id: 'm3', name: 'with_image', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Look at this' }] }),
        remote({ id: 'm4', name: 'carousel_only', components: [{ type: 'CAROUSEL' }] }),
      ]
      const res = await api().post('/v1/channels/whatsapp/templates/sync').set(as(fx.tokens.admin))
      assert.equal(res.status, 200, res.body.message)
      const byName = Object.fromEntries(res.body.data.map((template) => [template.name, template]))
      assert.deepEqual(Object.keys(byName).sort(), ['order_shipped', 'promo', 'with_image'], 'a template without a text body is skipped')
      assert.equal(byName.order_shipped.status, 'APPROVED')
      assert.equal(byName.order_shipped.createdBy, 'Admin', 'who made it is kept')
      assert.equal(byName.promo.status, 'REJECTED')
      assert.equal(byName.promo.rejectionReason, 'INVALID_FORMAT')
      assert.equal(byName.promo.createdBy, null)
      assert.equal(byName.with_image.supported, false)
      assert.equal(byName.order_shipped.supported, true)
    })

    test('a template deleted at Meta disappears here; running Sync twice changes nothing more', async () => {
      await Template.create({ name: 'old_one', language: 'en', category: 'UTILITY', body: 'Old', status: 'APPROVED' })
      whatsapp.listTemplates = async () => [remote()]
      const first = await api().post('/v1/channels/whatsapp/templates/sync').set(as(fx.tokens.admin))
      assert.deepEqual(first.body.data.map((template) => template.name), ['order_shipped'])
      const second = await api().post('/v1/channels/whatsapp/templates/sync').set(as(fx.tokens.admin))
      assert.deepEqual(second.body.data.map((template) => template.name), ['order_shipped'])
      assert.equal(await Template.countDocuments({}), 1)
    })

    test('when Meta cannot be asked the saved templates are left alone and the reason is readable', async () => {
      await Template.create({ name: 'keep_me', language: 'en', category: 'UTILITY', body: 'Keep', status: 'APPROVED' })
      whatsapp.listTemplates = async () => {
        throw Object.assign(new Error('(#200) permission'), { code: 200 })
      }
      const res = await api().post('/v1/channels/whatsapp/templates/sync').set(as(fx.tokens.admin))
      assert.equal(res.status, 424)
      assert.match(res.body.message, /whatsapp_business_management/)
      assert.equal(await Template.countDocuments({ name: 'keep_me' }), 1)
    })

    test('reads every page of Meta\'s list with the account token', async () => {
      // The real listTemplates talks to Meta through fetch, so fetch is faked here (the real helper is put back first).
      whatsapp.listTemplates = realListTemplates
      const pages = [
        { data: [remote()], paging: { cursors: { after: 'CURSOR1' }, next: 'https://graph.facebook.com/next' } },
        { data: [remote({ id: 'm2', name: 'second_page' })], paging: { cursors: { after: 'CURSOR2' } } },
      ]
      const urls = []
      globalThis.fetch = async (url) => {
        urls.push(String(url))
        return { ok: true, status: 200, json: async () => pages[urls.length - 1] }
      }
      const listed = await whatsapp.listTemplates('WABA1', 'watoken')
      assert.deepEqual(listed.map((template) => template.name), ['order_shipped', 'second_page'])
      assert.equal(urls.length, 2)
      assert.match(urls[0], /\/WABA1\/message_templates\?/)
      assert.match(urls[0], /access_token=watoken/)
      assert.doesNotMatch(urls[0], /after=/)
      assert.match(urls[1], /after=CURSOR1/)
    })
  })

  describe('list and delete', () => {
    test('lists the saved templates, newest first', async () => {
      await Template.create({ name: 'first_one', language: 'en', category: 'UTILITY', body: 'One', createdAt: new Date('2026-01-01') })
      await Template.create({ name: 'second_one', language: 'en', category: 'UTILITY', body: 'Two', createdAt: new Date('2026-02-01') })
      const res = await api().get('/v1/channels/whatsapp/templates').set(as(fx.tokens.admin))
      assert.equal(res.status, 200)
      assert.deepEqual(res.body.data.map((template) => template.name), ['second_one', 'first_one'])
    })

    test('deletes the template at Meta (that language only) and then here', async () => {
      const made = (await create(TEMPLATE)).body.data
      await create({ ...TEMPLATE, language: 'hi' })
      await new Promise((resolve) => setTimeout(resolve, 1100))
      const res = await api().post(`/v1/channels/whatsapp/templates/${made.id}/delete`).set(as(fx.tokens.admin))
      assert.equal(res.status, 200, res.body.message)
      assert.deepEqual(calls.at(-1), ['delete', 'WABA1', 'order_shipped', 'meta-1', 'watoken'])
      assert.deepEqual((await Template.find()).map((template) => template.language), ['hi'])
    })

    test('keeps the template here when Meta does not delete it, and answers 404 for an unknown one', async () => {
      const made = (await create(TEMPLATE)).body.data
      whatsapp.deleteTemplate = async () => {
        throw new Error('Meta is down')
      }
      const failed = await api().post(`/v1/channels/whatsapp/templates/${made.id}/delete`).set(as(fx.tokens.admin))
      assert.equal(failed.status, 424)
      assert.equal(await Template.countDocuments({}), 1)
      const unknown = await api().post('/v1/channels/whatsapp/templates/64b7f0f0f0f0f0f0f0f0f0f0/delete').set(as(fx.tokens.admin))
      assert.equal(unknown.status, 404)
      assert.equal((await api().post('/v1/channels/whatsapp/templates/nope/delete').set(as(fx.tokens.admin))).status, 400)
    })
  })
})
