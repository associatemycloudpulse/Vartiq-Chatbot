// Mongoose plugin that shapes documents for the frontend when calling toJSON().
// Imported by every model in models/*.model.js.

/**
 * Converts Date values (also inside arrays) to millisecond timestamps; other values are returned unchanged.
 * Used in: this file (toClient transform, and recursively for arrays).
 */
const toTimestamps = (value) => {
  if (value instanceof Date) return value.getTime()
  if (Array.isArray(value)) return value.map(toTimestamps)
  return value
}

/**
 * Schema plugin: on toJSON() renames _id to `id`, removes __v and any `hidden` fields (e.g. password),
 * and turns dates into ms timestamps.
 * Used in: models/user.model.js, models/contact.model.js, models/conversation.model.js (messages and conversations),
 * models/article.model.js, models/articleCategory.model.js, models/demoRequest.model.js.
 */
export default function toClient(schema, { hidden = [] } = {}) {
  // Called by Mongoose for every toJSON() on documents of this schema.
  const transform = (doc, ret) => {
    ret.id = String(ret._id)
    delete ret._id
    delete ret.__v
    for (const key of hidden) delete ret[key]
    for (const key of Object.keys(ret)) ret[key] = toTimestamps(ret[key])
    return ret
  }
  schema.set('toJSON', { virtuals: false, transform })
}
