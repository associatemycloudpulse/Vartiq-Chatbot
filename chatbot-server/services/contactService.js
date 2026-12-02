// Contact business logic (Contact model): list, save, delete, and conversation history.
// Imported by controllers/contactController.js.
import { StatusCodes } from 'http-status-codes'
import { isValidPhoneNumber } from 'libphonenumber-js'
import * as yup from 'yup'
import constant from '../helpers/constant.js'
import { decodeCursor, encodeCursor } from '../helpers/cursor.js'
import helper from '../helpers/helper.js'
import CampaignDelivery from '../models/campaignDelivery.model.js'
import Contact from '../models/contact.model.js'
import Conversation from '../models/conversation.model.js'
import Message from '../models/message.model.js'

/**
 * Trims and de-duplicates tag labels, dropping blanks.
 * Used in: this file (save).
 */
const normalizeLabels = (labels) =>
  [...new Set((labels ?? []).map((label) => String(label).trim()).filter(Boolean))]

// Same shape check as the save form's email field. Used in: this file (cleanImportRow).
const isEmail = (value) => value.length <= 254 && yup.string().email().isValidSync(value)

// A spreadsheet cell as trimmed text (numbers such as a phone number become text; empty cells become ''), cut to `max`.
// Used in: this file (cleanImportRow).
const cell = (value, max) => (value === null || value === undefined ? '' : String(value).trim().slice(0, max))

// The spreadsheet line of an uploaded row: its `_row`, else its place in the chunk + 2 (the header is line 1).
// Used in: this file (importMany, checkMany).
const rowNumberOf = (row, index) => (Number.isInteger(row._row) && row._row > 0 ? row._row : index + 2)

/**
 * Turns one uploaded row into contact fields, or says why it is rejected: { fields } or { reason } where the reason is a code
 * the React app translates ('missing_name', 'missing_email', 'invalid_email', 'missing_phone'). Tags may be one cell ("vip, paid") or a list.
 * Used in: this file (importMany).
 */
const cleanImportRow = (row, tag) => {
  const limits = constant.contactImport
  const email = cell(row.email, 254).toLowerCase()
  const name = cell(row.name, limits.nameMax)
  if (!name) return { reason: 'missing_name' }
  if (!email) return { reason: 'missing_email' }
  if (!isEmail(email)) return { reason: 'invalid_email' }
  const phone = cell(row.phone, limits.phoneMax)
  if (!phone) return { reason: 'missing_phone' }
  const rawLabels = Array.isArray(row.labels) ? row.labels : String(row.labels ?? '').split(/[,;|]/)
  const labels = normalizeLabels([...rawLabels.map((label) => cell(label, limits.labelMax)), tag]).slice(0, limits.maxLabels)
  return {
    fields: {
      name,
      email,
      phone,
      company: cell(row.company, limits.companyMax),
      city: cell(row.city, limits.cityMax),
      notes: cell(row.notes, limits.notesMax),
      labels,
    },
  }
}

/**
 * Builds a short history row for the contacts drawer (no full message thread), from the conversation's message summary.
 * Used in: this file (history).
 */
const toHistoryItem = (conversation) => {
  const { id, inbox, status, labels, messageCount, firstMessage, lastMessage } = conversation.toJSON()
  return {
    id,
    inbox,
    status,
    labels,
    messageCount,
    firstText: firstMessage?.text || '',
    preview: lastMessage?.text || firstMessage?.text || '',
    startedAt: firstMessage?.createdAt ? new Date(firstMessage.createdAt).getTime() : conversation.createdAt.getTime(),
    lastMessageAt: lastMessage?.createdAt ? new Date(lastMessage.createdAt).getTime() : conversation.lastMessageAt.getTime(),
  }
}

/**
 * Contact service methods. Used in: controllers/contactController.js.
 */
export const contactService = {
  /**
   * Unsubscribes the contact named by a campaign email's token: from then on campaigns skip them. Safe to repeat.
   * Throws 400 'contact.unsubscribe_invalid' for a bad token and 404 'contact.not_found' when the contact was deleted.
   * Used in: controllers/contactController.js (unsubscribe, POST /v1/contacts/unsubscribe).
   */
  unsubscribe: async (token) => {
    let contactId
    try {
      contactId = helper.readUnsubscribeToken(token)
    } catch {
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'contact.unsubscribe_invalid')
    }
    const { matchedCount } = await Contact.updateOne({ _id: contactId, unsubscribedAt: null }, { unsubscribedAt: new Date() })
    if (!matchedCount && !(await Contact.exists({ _id: contactId }))) throw helper.httpError(StatusCodes.NOT_FOUND, 'contact.not_found')
    // Credit the campaign report of the email this link came from: their most recent sent campaign email.
    if (matchedCount) {
      await CampaignDelivery.findOneAndUpdate({ contact: contactId, status: 'sent' }, { unsubscribedAt: new Date() }, { sort: { sentAt: -1 } })
    }
  },

  /**
   * One page of contacts, most recently active first. `q` keeps the contacts whose name, email, company, city or a tag
   * contains the text (taken literally, ignoring capitals). `before` is the `nextCursor` of the previous page (none = the
   * first page). Returns { contacts, hasMore, nextCursor } and, on the first page only, `total` (how many contacts match,
   * not just this page).
   * Used in: controllers/contactController.js (list, GET /v1/contacts/list).
   */
  list: async ({ q = '', before, limit = constant.contactPaging.pageSize } = {}) => {
    const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    const filter = pattern ? { $or: [{ name: pattern }, { email: pattern }, { company: pattern }, { city: pattern }, { labels: pattern }] } : {}
    const cursor = before ? decodeCursor(before, ['int', 'id']) : null
    let page = filter
    if (cursor) {
      const at = new Date(cursor[0])
      page = { $and: [filter, { $or: [{ lastActivity: { $lt: at } }, { lastActivity: at, _id: { $lt: cursor[1] } }] }] }
    }
    const [found, total] = await Promise.all([
      Contact.find(page)
        .sort({ lastActivity: -1, _id: -1 })
        .limit(limit + 1),
      cursor ? undefined : Contact.countDocuments(filter),
    ])
    const shown = found.slice(0, limit)
    const hasMore = found.length > limit
    return {
      contacts: shown.map((contact) => contact.toJSON()),
      hasMore,
      nextCursor: hasMore ? encodeCursor([shown.at(-1).lastActivity.getTime(), shown.at(-1).id]) : null,
      ...(total !== undefined && { total }),
    }
  },

  /**
   * Creates a contact, or updates the one with `id`; rejects an email already used by another contact.
   * Used in: controllers/contactController.js (save, POST /v1/contacts/save).
   */
  save: async ({ id, name, email, phone, company, city, labels, notes, contactContent }) => {
    if (email) {
      const duplicate = await Contact.exists({ email, ...(id && { _id: { $ne: id } }) })
      if (duplicate) throw helper.httpError(StatusCodes.CONFLICT, 'contact.email_exist')
    }

    const fields = {
      name,
      phone,
      ...(contactContent !== undefined && { contactContent }),
      company,
      city,
      ...(labels !== undefined && { labels: normalizeLabels(labels) }),
      ...(notes !== undefined && { notes }),
    }

    // A phone number that is new or changed must be a real international number ("+919876543210"); one the contact already has
    // is accepted as it is, so contacts saved before this check can still be edited.
    if (phone && phone !== (id ? (await Contact.findById(id).select('phone').lean())?.phone : '') && !isValidPhoneNumber(phone)) {
      throw helper.httpError(StatusCodes.BAD_REQUEST, 'contact.phone_invalid')
    }

    if (!id) {
      return (await Contact.create({ ...fields, ...(email && { email }) })).toJSON()
    }

    const contact = await Contact.findById(id)
    if (!contact) throw helper.httpError(StatusCodes.NOT_FOUND, 'contact.not_found')

    Object.assign(contact, fields)
    if (email) contact.email = email
    else contact.set('email', undefined)
    await contact.save()
    return contact.toJSON()
  },


  /**
   * Checks one chunk of an uploaded file for the import preview without saving anything: each row gets the same checks the import
   * applies (so the preview and the import never disagree) and says whether its email already belongs to a contact (the import
   * would update it). A repeat of an email inside the file is found by the caller, which sees every chunk.
   * Returns { results: [{ row, email, reason, existing }] } in the order of the rows; `reason` is null for a row that can be imported.
   * Used in: controllers/contactController.js (checkMany, POST /v1/contacts/import/check).
   */
  checkMany: async ({ contacts }) => {
    const checked = contacts.map((row, index) => {
      const { fields, reason } = cleanImportRow(row, '')
      return { row: rowNumberOf(row, index), email: fields?.email ?? cell(row.email, 254).toLowerCase(), reason: reason ?? null }
    })
    const emails = checked.filter((item) => !item.reason).map((item) => item.email)
    const known = new Set(emails.length ? await Contact.distinct('email', { email: { $in: emails } }) : [])
    return { results: checked.map((item) => ({ ...item, existing: !item.reason && known.has(item.email) })) }
  },

  /**
   * Adds the contacts of one chunk of an uploaded Excel / CSV file in a single bulk write. A contact is found by email: a new
   * email creates a contact, a known one is updated — only the columns that have a value are overwritten, uploaded tags are
   * added to the existing ones, and unsubscribed contacts stay unsubscribed. Rows without a valid name or email, and a repeat
   * of an email earlier in the same file, are skipped and listed with their spreadsheet row number (the row's `_row`,
   * else its place in the chunk + 2: the header is row 1). Returns { created, updated, skipped, errors: [{ row, email, reason }] }.
   * Used in: controllers/contactController.js (importMany, POST /v1/contacts/import).
   */
  importMany: async ({ contacts, tag = '' }) => {
    const errors = []
    const seen = new Set()
    const operations = []
    contacts.forEach((row, index) => {
      const rowNumber = rowNumberOf(row, index)
      const { fields, reason } = cleanImportRow(row, tag)
      const failure = reason ?? (seen.has(fields.email) ? 'duplicate_in_file' : null)
      if (failure) {
        errors.push({ row: rowNumber, email: cell(row.email, 254), reason: failure })
        return
      }
      seen.add(fields.email)
      const { labels, name, email, ...optional } = fields
      const filled = Object.fromEntries(Object.entries(optional).filter(([, value]) => value))
      operations.push({
        updateOne: {
          filter: { email },
          update: {
            $set: { name, ...filled },
            ...(labels.length && { $addToSet: { labels: { $each: labels } } }),
            $setOnInsert: { lastActivity: new Date() },
          },
          upsert: true,
        },
      })
    })
    if (!operations.length) return { created: 0, updated: 0, skipped: errors.length, errors }
    const result = await Contact.bulkWrite(operations, { ordered: false })
    return {
      created: result.upsertedCount,
      updated: result.matchedCount,
      skipped: errors.length,
      errors,
    }
  },

  /**
   * Deletes a contact and their conversations.
   * Used in: controllers/contactController.js (remove, POST /v1/contacts/delete).
   */
  remove: async (id) => {
    const contact = await Contact.findByIdAndDelete(id)
    if (!contact) throw helper.httpError(StatusCodes.NOT_FOUND, 'contact.not_found')
    const conversationIds = await Conversation.distinct('_id', { contact: id })
    await Message.deleteMany({ conversation: { $in: conversationIds } })
    await Conversation.deleteMany({ contact: id })
    return { id }
  },

  /**
   * Returns conversation history for one contact (newest activity first, at most constant.contactPaging.historyLimit).
   * Used in: controllers/contactController.js (history, POST /v1/contacts/history).
   */
  history: async (contactId) => {
    const exists = await Contact.exists({ _id: contactId })
    if (!exists) throw helper.httpError(StatusCodes.NOT_FOUND, 'contact.not_found')

    const conversations = await Conversation.find({ contact: contactId })
      .sort({ lastMessageAt: -1 })
      .limit(constant.contactPaging.historyLimit)
    return conversations.map(toHistoryItem)
  },
}
