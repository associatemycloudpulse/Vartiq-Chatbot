// ArticleCategory model ("articlecategories" collection): help-center sections such as "Getting started".
// Imported by services/helpCenterService.js.
import mongoose from 'mongoose'
import toClient from './plugins/toClient.js'

/**
 * Schema for a help-center category.
 * Used in: this file (ArticleCategory model below).
 */
const ArticleCategorySchema = new mongoose.Schema(
  {
    // Readable string id (e.g. "getting-started") instead of an ObjectId; articles reference it via categoryId.
    _id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    // Display order in the help center (ascending).
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
)

ArticleCategorySchema.plugin(toClient)

// Used in: services/helpCenterService.js (list, save).
const ArticleCategory = mongoose.model('ArticleCategory', ArticleCategorySchema)

export default ArticleCategory
