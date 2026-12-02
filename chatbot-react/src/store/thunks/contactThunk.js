// Contacts API thunks. Results handled in store/slices/contactSlice.js.
// Imported by: store/slices/contactSlice.js, pages/admin/contacts/Contacts.jsx,
// pages/admin/contacts/ContactFormModal.jsx.
import { pathObj } from 'services/apiPath'
import { apiGet, apiPost, apiPostIdempotent } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

// Contacts asked for in one page. Used in: this file (fetchContacts).
export const PAGE_SIZE = 50

/**
 * Loads one page of contacts into `contact.contacts`: the first page of the contacts matching the search text in the
 * store, or with `{ append: true }` the next page after the ones already loaded (sending the `nextCursor` of the last
 * answer as `before`). The first page's answer also says how many contacts match.
 * API: GET contacts/list (pathObj.CONTACT_LIST).
 * Used in: pages/admin/contacts/Contacts.jsx (on mount, when the search text changes, "Load more").
 */
export const fetchContacts = createApiThunk('contact/fetchContacts', (arg, { getState, signal }) => {
  const { nextCursor, search } = getState().contact
  const append = Boolean(arg?.append)
  return apiGet(
    pathObj.CONTACT_LIST,
    { q: search.trim() || undefined, before: append ? nextCursor || undefined : undefined, limit: PAGE_SIZE },
    { signal },
  )
})

/**
 * Creates or updates a contact; ContactSlice upserts the result in the list.
 * API: POST contacts/save (pathObj.SAVE_CONTACT).
 * Used in: pages/admin/contacts/ContactFormModal.jsx (form submit).
 */
export const saveContact = createApiThunk('contact/saveContact', (payload) => apiPostIdempotent(pathObj.SAVE_CONTACT, payload))

/**
 * Uploads one chunk of rows read from an Excel / CSV file ({ contacts, tag }); resolves with { created, updated, skipped, errors }.
 * API: POST contacts/import (pathObj.CONTACT_IMPORT).
 * Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const importContacts = createApiThunk('contact/importContacts', (payload) => apiPost(pathObj.CONTACT_IMPORT, payload))

/**
 * Checks one chunk of rows for the import preview ({ contacts }) without saving; resolves with { results: [{ row, email, reason, existing }] }.
 * API: POST contacts/import/check (pathObj.CONTACT_IMPORT_CHECK).
 * Used in: pages/admin/contacts/ContactImportModal.jsx (step 3, preview).
 */
export const checkContacts = createApiThunk('contact/checkContacts', (payload) => apiPost(pathObj.CONTACT_IMPORT_CHECK, payload))

/**
 * Deletes a contact; ContactSlice removes it from the list.
 * API: POST contacts/delete (pathObj.DELETE_CONTACT).
 * Used in: pages/admin/contacts/Contacts.jsx (drawer delete).
 */
export const deleteContact = createApiThunk('contact/deleteContact', (id) => apiPost(pathObj.DELETE_CONTACT, { id }))

/**
 * Loads conversation history for one contact into `contact.history`.
 * API: POST contacts/history (pathObj.CONTACT_HISTORY).
 * Used in: pages/admin/contacts/Contacts.jsx (when a contact is selected).
 */
export const fetchContactHistory = createApiThunk('contact/fetchContactHistory', (contactId, { signal }) =>
  apiPost(pathObj.CONTACT_HISTORY, { contactId }, {}, { signal }),
)
