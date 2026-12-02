// HTTP handlers for customer contacts; they call services/contactService.js.
// Imported by routes/contact/contactRouter.js.
import { StatusCodes } from 'http-status-codes'
import helper from '../helpers/helper.js'
import { contactService } from '../services/contactService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Sends the small HTML page shown to a person who followed an unsubscribe link (a page, not JSON).
 * Used in: this file (unsubscribePage, unsubscribe).
 */
const sendPage = async (res, status, title, message, token = null) => {
  const html = await helper.renderTemplate('unsubscribe.ejs', { title, message, token })
  res.status(status).type('html').send(html)
}

/**
 * Contact route handlers. Used in: routes/contact/contactRouter.js.
 */
export const contactController = {
  /**
   * Public page behind the "Unsubscribe" link of a campaign email: asks the person to confirm with a button (so a mail
   * scanner that merely opens the link cannot unsubscribe anyone).
   * Used in: routes/contact/contactRouter.js (GET /v1/contacts/unsubscribe).
   */
  unsubscribePage: async (req, res) => {
    const { token } = req.query
    try {
      helper.readUnsubscribeToken(token)
    } catch {
      return sendPage(res, StatusCodes.BAD_REQUEST, 'This link is not valid', req.__('contact.unsubscribe_invalid'))
    }
    return sendPage(res, StatusCodes.OK, 'Unsubscribe', 'Press the button to stop receiving emails from this business.', token)
  },

  /**
   * Public: unsubscribes the contact of the token (from the page's button, or a mail program's one-click unsubscribe).
   * Used in: routes/contact/contactRouter.js (POST /v1/contacts/unsubscribe).
   */
  unsubscribe: async (req, res) => {
    const token = req.query.token ?? req.body?.token
    try {
      await contactService.unsubscribe(token)
    } catch (err) {
      const status = err.status ?? StatusCodes.INTERNAL_SERVER_ERROR
      if (status >= 500) console.error(err)
      return sendPage(res, status, 'Could not unsubscribe', req.__(status >= 500 ? 'common.something_went_wrong' : err.message))
    }
    return sendPage(res, StatusCodes.OK, 'You are unsubscribed', 'You will not receive more emails from this business.')
  },

  /**
   * Returns one page of contacts (most recently active first), filtered by the search text, with how many match.
   * Used in: routes/contact/contactRouter.js (GET /v1/contacts/list).
   */
  list: async (req, res) => {
    const page = await contactService.list(req.validated)
    sendResponse(res, StatusCodes.OK, page, req.__('common.fetched'))
  },

  /**
   * Creates a contact (201) or updates it when `id` is in the body (200).
   * Used in: routes/contact/contactRouter.js (POST /v1/contacts/save).
   */
  save: async (req, res) => {
    const contact = await contactService.save(req.body)
    sendResponse(res, req.body.id ? StatusCodes.OK : StatusCodes.CREATED, contact, req.__('contact.saved'))
  },

  /**
   * Checks one chunk of an uploaded Excel / CSV file for the import preview (nothing is saved): the problem of each row, if any,
   * and whether its email already exists.
   * Used in: routes/contact/contactRouter.js (POST /v1/contacts/import/check).
   */
  checkMany: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await contactService.checkMany(req.body), req.__('contact.checked'))
  },

  /**
   * Adds or updates the contacts of one chunk of an uploaded Excel / CSV file; answers with the counts and rejected rows.
   * Used in: routes/contact/contactRouter.js (POST /v1/contacts/import).
   */
  importMany: async (req, res) => {
    sendResponse(res, StatusCodes.OK, await contactService.importMany(req.body), req.__('contact.imported'))
  },

  /**
   * Deletes a contact (and their conversations).
   * Used in: routes/contact/contactRouter.js (POST /v1/contacts/delete).
   */
  remove: async (req, res) => {
    const result = await contactService.remove(req.body.id)
    sendResponse(res, StatusCodes.OK, result, req.__('contact.deleted'))
  },

  /**
   * Returns conversation history for one contact.
   * Used in: routes/contact/contactRouter.js (POST /v1/contacts/history).
   */
  history: async (req, res) => {
    const history = await contactService.history(req.body.contactId)
    sendResponse(res, StatusCodes.OK, history, req.__('common.fetched'))
  },
}
