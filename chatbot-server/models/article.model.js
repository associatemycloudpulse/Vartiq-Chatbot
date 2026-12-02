// Article model ("articles" collection): help-center articles.
// Imported by services/helpCenterService.js.
import mongoose from 'mongoose'
import constant from '../helpers/constant.js'
import toClient from './plugins/toClient.js'

/**
 * Schema for a help-center article.
 * Used in: this file (Article model below).
 */
const ArticleSchema = new mongoose.Schema(
  {
    // URL-friendly unique name built from the title (services/helpCenterService.js uniqueSlug).
    slug: { type: String, required: true, trim: true, unique: true },
    title: { type: String, required: true, trim: true },
    // String _id of an ArticleCategory.
    categoryId: { type: String, ref: 'ArticleCategory', required: true },
    // Short preview text (first paragraph, max 160 chars).
    excerpt: { type: String, trim: true, default: '' },
    // Article content as an array of paragraphs.
    body: { type: [String], default: [] },
    // draft or published; only published articles are shown to signed-out visitors.
    status: { type: String, enum: Object.values(constant.articleStatus), default: constant.articleStatus.draft },
    views: { type: Number, default: 0, min: 0 },
    // Answers to "Was this article helpful?" (one per visitor per hour, see services/helpCenterService.js recordFeedback).
    helpful: { type: Number, default: 0, min: 0 },
    notHelpful: { type: Number, default: 0, min: 0 },
    // User who created the article (hidden from API responses).
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

ArticleSchema.plugin(toClient, { hidden: ['author'] })
// Speeds up filtering articles by status and category.
ArticleSchema.index({ status: 1, categoryId: 1 })

// Used in: services/helpCenterService.js (list, save, updateStatus, uniqueSlug).
const Article = mongoose.model('Article', ArticleSchema)

export default Article
