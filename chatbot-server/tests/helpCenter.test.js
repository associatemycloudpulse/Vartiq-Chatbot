// Tests for saving help-center articles: the content must be a real text (a lone "." used to be saved and shown as the
// article's excerpt), and the excerpt is the first paragraph. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import request from 'supertest'
import { startTestServer } from './helpers/testServer.js'

let ctx
let fx
let ArticleCategory
let Article

before(async () => {
  ctx = await startTestServer()
  ;({ default: ArticleCategory } = await ctx.load('models/articleCategory.model.js'))
  ;({ default: Article } = await ctx.load('models/article.model.js'))
})
after(async () => {
  await ctx?.stop()
})
beforeEach(async () => {
  fx = await ctx.reset()
  await Promise.all([ArticleCategory.deleteMany({}), Article.deleteMany({})])
  await ArticleCategory.create({ _id: 'billing', name: 'Billing', description: 'Plans', order: 1 })
})

const save = (body) =>
  request(ctx.baseUrl).post('/v1/help-center/articles/save').set({ Authorization: `Bearer ${fx.tokens.admin}` }).send({ title: 'Reset your password', categoryId: 'billing', status: 'published', ...body })

describe('article content', () => {
  test('a body that is only punctuation or too short is refused and nothing is saved', async () => {
    for (const body of ['.', '   .  ', 'Reset it', '\n\n.\n']) {
      const res = await save({ body })
      assert.equal(res.status, 400, JSON.stringify(body))
    }
    assert.equal((await save({ body: '' })).status, 400)
    assert.equal(await Article.countDocuments(), 0)
  })

  test('a real body is saved and its first paragraph becomes the excerpt', async () => {
    const res = await save({ body: 'Open Settings and choose Security.\n\nThen pick Change password.' })
    assert.equal(res.status, 201, res.body.message)
    assert.equal(res.body.data.excerpt, 'Open Settings and choose Security.')
    assert.deepEqual(res.body.data.body, ['Open Settings and choose Security.', 'Then pick Change password.'])
  })
})

const api = () => request(ctx.baseUrl)
const admin = () => ({ Authorization: `Bearer ${fx.tokens.admin}` })
const post = (path, body, headers = admin()) => api().post(`/v1/help-center/${path}`).set(headers).send(body)

describe('categories', () => {
  test('an admin adds a category (its id comes from the name), renames it and deletes it when empty', async () => {
    const created = await post('categories/save', { name: 'Team & permissions', description: 'Roles' })
    assert.equal(created.status, 201, created.body.message)
    assert.equal(created.body.data.id, 'team-permissions')
    assert.equal(created.body.data.order, 2, 'goes to the end of the list')

    const twin = await post('categories/save', { name: 'Team & permissions' })
    assert.equal(twin.body.data.id, 'team-permissions-2', 'a second category with the same name gets its own id')

    const renamed = await post('categories/save', { id: 'team-permissions', name: 'Teams', description: '' })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.data.name, 'Teams')

    assert.equal((await post('categories/delete', { id: 'team-permissions' })).status, 200)
    assert.equal(await ArticleCategory.exists({ _id: 'team-permissions' }), null)
  })

  test('a category with articles, an unknown one and bad input are refused', async () => {
    await post('articles/save', { title: 'Plans', categoryId: 'billing', body: 'Plans are billed monthly.' })
    const full = await post('categories/delete', { id: 'billing' })
    assert.equal(full.status, 409)
    assert.equal(await ArticleCategory.exists({ _id: 'billing' }) !== null, true)
    assert.equal((await post('categories/delete', { id: 'nope' })).status, 404)
    assert.equal((await post('categories/save', { id: 'nope', name: 'X1' })).status, 404)
    assert.equal((await post('categories/save', { name: 'a' })).status, 400)
    assert.equal((await post('categories/delete', { id: { $ne: 1 } })).status, 400)
  })

  test('only an admin may change them', async () => {
    for (const token of [fx.tokens.agentA, fx.tokens.publicUser]) {
      assert.equal((await post('categories/save', { name: 'Sneaky' }, { Authorization: `Bearer ${token}` })).status, 403)
    }
    assert.equal((await api().post('/v1/help-center/categories/save').send({ name: 'Sneaky' })).status, 401)
  })
})

describe('articles: delete, archive and views', () => {
  const makeArticle = async (extra = {}) => (await post('articles/save', { title: 'Plans', categoryId: 'billing', body: 'Plans are billed monthly.', status: 'published', ...extra })).body.data

  test('an admin deletes an article', async () => {
    const article = await makeArticle()
    assert.equal((await post('articles/delete', { articleId: article.id })).status, 200)
    assert.equal(await Article.countDocuments(), 0)
    assert.equal((await post('articles/delete', { articleId: article.id })).status, 404)
  })

  test('an archived article is kept for admins and hidden from visitors', async () => {
    const article = await makeArticle()
    assert.equal((await post('articles/status', { articleId: article.id, status: 'archived' })).body.data.status, 'archived')
    const publicList = await api().get('/v1/help-center/articles')
    assert.equal(publicList.body.data.articles.length, 0)
    const adminList = await api().get('/v1/help-center/articles').set(admin())
    assert.deepEqual(adminList.body.data.articles.map((item) => item.status), ['archived'])
    assert.equal((await post('articles/status', { articleId: article.id, status: 'gone' })).status, 400)
  })

  test('opening a published article counts one view per visitor per hour; drafts and unknown slugs count nothing', async () => {
    const article = await makeArticle()
    const draft = await makeArticle({ title: 'Not ready', status: 'draft' })
    const view = (slug) => api().post('/v1/help-center/articles/view').send({ slug })

    assert.equal((await view(article.slug)).body.data.counted, true)
    assert.equal((await view(article.slug)).body.data.counted, false, 'a refresh is not a new view')
    assert.equal((await view(draft.slug)).body.data.counted, false)
    assert.equal((await view('does-not-exist')).body.data.counted, false)
    assert.equal((await Article.findById(article.id)).views, 1)
    assert.equal((await Article.findById(draft.id)).views, 0)
    assert.equal((await api().post('/v1/help-center/articles/view').send({})).status, 400)
  })
})

describe('"Was this article helpful?"', () => {
  test('counts one answer per visitor and article, only on published articles', async () => {
    const article = (await post('articles/save', { title: 'Plans', categoryId: 'billing', body: 'Plans are billed monthly.', status: 'published' })).body.data
    const draft = (await post('articles/save', { title: 'Soon', categoryId: 'billing', body: 'Not ready yet at all.', status: 'draft' })).body.data
    const vote = (slug, helpful) => api().post('/v1/help-center/articles/feedback').send({ slug, helpful })

    assert.equal((await vote(article.slug, true)).body.data.counted, true)
    assert.equal((await vote(article.slug, false)).body.data.counted, false, 'the same visitor cannot vote again')
    assert.equal((await vote(draft.slug, true)).body.data.counted, false)
    const saved = await Article.findById(article.id)
    assert.equal(saved.helpful, 1)
    assert.equal(saved.notHelpful, 0)
    assert.equal((await api().post('/v1/help-center/articles/feedback').send({ slug: article.slug })).status, 400)
  })
})
