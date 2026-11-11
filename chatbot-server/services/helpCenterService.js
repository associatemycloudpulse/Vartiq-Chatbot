// Help-center business logic (Article, ArticleCategory models): list, create/update/delete articles, change status,
// manage categories, count views.
// Imported by controllers/helpCenterController.js.
import { StatusCodes } from 'http-status-codes'
import constant from '../helpers/constant.js'
import helper from '../helpers/helper.js'
import Article from '../models/article.model.js'
import ArticleCategory from '../models/articleCategory.model.js'

// What visitors see (published articles and the categories), kept for PUBLIC_LIST_MS so a busy help center does not
// read MongoDB on every page view. Emptied whenever an article or category changes (see the end of this file); view
// counts in it may lag by up to PUBLIC_LIST_MS. Each server process keeps its own copy.
// Used in: this file (list and the change wrappers below).
const PUBLIC_LIST_MS = 30 * 1000
let publicList = null

// Help-center categories created on an empty database, so a new workspace has somewhere to put its first article.
// Admins add, rename and delete categories afterwards (saveCategory / removeCategory). Used in: this file (ensureDefaultCategories).
const DEFAULT_CATEGORIES = [
  { _id: 'getting-started', name: 'Getting started', description: 'Set up your workspace and first inbox.', order: 1 },
  { _id: 'channels', name: 'Channels', description: 'Connect your website chat and Messenger.', order: 2 },
  { _id: 'billing', name: 'Billing & account', description: 'Plans, invoices and account security.', order: 3 },
]

/**
 * Builds a URL slug from the title that no other article uses, adding -2, -3, ... if needed
 * (`excludeId` skips the article being edited). Used in: this file (save).
 */
const uniqueSlug = async (title, excludeId) => {
  const base = helper.slugify(title) || 'article'
  let slug = base
  for (let suffix = 2; await Article.exists({ slug, ...(excludeId && { _id: { $ne: excludeId } }) }); suffix += 1) {
    slug = `${base}-${suffix}`
  }
  return slug
}

// When each visitor last opened or rated each article (key "view|ip|slug" / "vote|ip|slug"), so a refresh does not add
// another view or vote. Lives in memory: after a restart a visitor may count once more, which is acceptable for counters.
// Used in: this file (countOnce).
const recentViews = new Map()

/**
 * Runs `count` (an update that returns true when it changed an article) at most once per visitor, kind and article within
 * constant.articleViewCooldownMinutes. Returns whether it counted.
 * Used in: this file (recordView, recordFeedback).
 */
const countOnce = async (key, count) => {
  const now = Date.now()
  const cooldown = constant.articleViewCooldownMinutes * 60 * 1000
  if (now - (recentViews.get(key) ?? 0) < cooldown) return false
  // Forget old entries so the map cannot grow without end.
  if (recentViews.size > 5000) for (const [oldKey, at] of recentViews) if (now - at >= cooldown) recentViews.delete(oldKey)
  const counted = await count()
  if (counted) recentViews.set(key, now)
  return counted
}

/**
 * Splits article text on new lines into an array of non-empty, trimmed paragraphs.
 * Used in: this file (save).
 */
const toParagraphs = (body) =>
  body
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)

/**
 * Help-center service methods. Used in: controllers/helpCenterController.js.
 */
export const helpCenterService = {
  /**
   * Inserts DEFAULT_CATEGORIES when the database has no help-center category yet; existing ones are never touched.
   * Several API processes starting together may all see an empty collection: the fixed ids make the second insert of
   * a category fail with a duplicate key, which only means another process got there first.
   * Used in: app.js (startup, after connecting to MongoDB).
   */
  ensureDefaultCategories: async () => {
    if (await ArticleCategory.exists({})) return
    try {
      await ArticleCategory.insertMany(DEFAULT_CATEGORIES, { ordered: false })
    } catch (err) {
      const errors = err.writeErrors ?? [err]
      if (!errors.every((error) => (error.code ?? error.err?.code) === 11000)) throw err
    }
  },

  /**
   * Returns { categories, articles }; only published articles unless includeDrafts is true (that public answer is
   * cached for PUBLIC_LIST_MS).
   * Used in: controllers/helpCenterController.js (list, GET /v1/help-center/articles).
   */
  list: async ({ includeDrafts }) => {
    if (!includeDrafts && publicList?.expiresAt > Date.now()) return publicList.data
    const filter = includeDrafts ? {} : { status: constant.articleStatus.published }
    const [categories, articles] = await Promise.all([
      ArticleCategory.find().sort({ order: 1, name: 1 }),
      Article.find(filter).sort({ createdAt: 1 }),
    ])
    const data = {
      categories: categories.map((category) => category.toJSON()),
      articles: articles.map((article) => article.toJSON()),
    }
    if (!includeDrafts) publicList = { data, expiresAt: Date.now() + PUBLIC_LIST_MS }
    return data
  },

  /**
   * Creates or updates an article after checking the category exists; builds paragraphs, excerpt and a unique slug.
   * Used in: controllers/helpCenterController.js (save, POST /v1/help-center/articles/save).
   */
  save: async (user, { id, title, categoryId, body, status }) => {
    if (!(await ArticleCategory.exists({ _id: categoryId }))) {
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'helpCenter.category_not_found')
    }

    const paragraphs = toParagraphs(body)
    const fields = {
      title,
      categoryId,
      status,
      body: paragraphs,
      excerpt: paragraphs[0].slice(0, 160),
      slug: await uniqueSlug(title, id),
    }

    if (!id) return (await Article.create({ ...fields, author: user._id })).toJSON()

    const article = await Article.findByIdAndUpdate(id, fields, { new: true, runValidators: true })
    if (!article) throw helper.httpError(StatusCodes.NOT_FOUND, 'helpCenter.article_not_found')
    return article.toJSON()
  },

  /**
   * Deletes an article for good; throws 404 if it is not found.
   * Used in: controllers/helpCenterController.js (removeArticle, POST /v1/help-center/articles/delete).
   */
  removeArticle: async ({ articleId }) => {
    if (!(await Article.findByIdAndDelete(articleId))) throw helper.httpError(StatusCodes.NOT_FOUND, 'helpCenter.article_not_found')
    return { id: articleId }
  },

  /**
   * Creates a category (its id is the name as a URL slug, made unique with -2, -3 ...) or, with `id`, changes the name
   * and description of an existing one. A new category goes to the end of the list.
   * Used in: controllers/helpCenterController.js (saveCategory, POST /v1/help-center/categories/save).
   */
  saveCategory: async ({ id, name, description }) => {
    if (id) {
      const category = await ArticleCategory.findByIdAndUpdate(id, { name, description }, { new: true })
      if (!category) throw helper.httpError(StatusCodes.NOT_FOUND, 'helpCenter.category_not_found')
      return category.toJSON()
    }
    const base = helper.slugify(name) || 'category'
    let slug = base
    for (let suffix = 2; await ArticleCategory.exists({ _id: slug }); suffix += 1) slug = `${base}-${suffix}`
    const last = await ArticleCategory.findOne().sort({ order: -1 }).select('order')
    return (await ArticleCategory.create({ _id: slug, name, description, order: (last?.order ?? 0) + 1 })).toJSON()
  },

  /**
   * Deletes a category that has no articles (409 'helpCenter.category_not_empty' otherwise, 404 when missing).
   * Used in: controllers/helpCenterController.js (removeCategory, POST /v1/help-center/categories/delete).
   */
  removeCategory: async ({ id }) => {
    if (!(await ArticleCategory.exists({ _id: id }))) throw helper.httpError(StatusCodes.NOT_FOUND, 'helpCenter.category_not_found')
    if (await Article.exists({ categoryId: id })) throw helper.httpError(StatusCodes.CONFLICT, 'helpCenter.category_not_empty')
    await ArticleCategory.deleteOne({ _id: id })
    return { id }
  },

  /**
   * Adds one view to a published article, at most once per visitor (IP) per article within
   * constant.articleViewCooldownMinutes. Unknown, draft and archived articles are ignored. Returns { counted }.
   * Used in: controllers/helpCenterController.js (recordView, POST /v1/help-center/articles/view).
   */
  recordView: async ({ slug }, ip) => ({
    counted: await countOnce(`view|${ip}|${slug}`, async () => {
      const { matchedCount } = await Article.updateOne({ slug, status: constant.articleStatus.published }, { $inc: { views: 1 } })
      return matchedCount > 0
    }),
  }),

  /**
   * Counts a visitor's answer to "Was this article helpful?" on a published article, at most once per visitor and
   * article per constant.articleViewCooldownMinutes. Returns { counted }.
   * Used in: controllers/helpCenterController.js (recordFeedback, POST /v1/help-center/articles/feedback).
   */
  recordFeedback: async ({ slug, helpful }, ip) => ({
    counted: await countOnce(`vote|${ip}|${slug}`, async () => {
      const field = helpful ? 'helpful' : 'notHelpful'
      const { matchedCount } = await Article.updateOne({ slug, status: constant.articleStatus.published }, { $inc: { [field]: 1 } })
      return matchedCount > 0
    }),
  }),

  /**
   * Sets an article's status (draft / published / archived); throws 404 if not found.
   * Used in: controllers/helpCenterController.js (updateStatus, POST /v1/help-center/articles/status).
   */
  updateStatus: async ({ articleId, status }) => {
    const article = await Article.findByIdAndUpdate(articleId, { status }, { new: true })
    if (!article) throw helper.httpError(StatusCodes.NOT_FOUND, 'helpCenter.article_not_found')
    return article.toJSON()
  },
}

// Every change to articles or categories empties the cached public list once it is saved (not before: a list read in
// between would cache the old content again).
for (const name of ['save', 'removeArticle', 'saveCategory', 'removeCategory', 'updateStatus']) {
  const change = helpCenterService[name]
  helpCenterService[name] = async (...args) => {
    try {
      return await change(...args)
    } finally {
      publicList = null
    }
  }
}
