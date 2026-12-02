// Contacts state — `store.contact`: contact list, search text, history and loading/saving flags.
// Imported by: store/rootReducer.js, pages/admin/contacts/Contacts.jsx.
import { createSlice } from '@reduxjs/toolkit'
import { deleteContact, fetchContactHistory, fetchContacts, saveContact } from 'store/thunks/contactThunk'

// Default contact state. Used in: this file (ContactSlice initialState).
const initialState = {
  // Loaded contacts (the server filters them by `search` and sends them a page at a time), whether more pages are
  // waiting, how many contacts match in all, and which request and search text the list belongs to.
  contacts: [],
  hasMore: false,
  // Cursor for the page after the loaded ones (sent back as `before` by "Load more"); null when there is none.
  nextCursor: null,
  total: 0,
  loadingMore: false,
  listRequestId: null,
  listSearch: '',
  search: '',
  status: 'idle',
  saving: false,
  deleting: false,
  history: [],
  historyStatus: 'idle',
  historyContactId: null,
}

/**
 * Contact slice. `status` / `contacts` / `search` / `history` are read in pages/admin/contacts/Contacts.jsx,
 * `saving` in pages/admin/contacts/ContactFormModal.jsx.
 */
const ContactSlice = createSlice({
  name: 'contact',
  initialState,
  reducers: {
    // Stores the contacts search box text. Used in: pages/admin/contacts/Contacts.jsx (search input).
    setContactSearch: (state, action) => {
      state.search = action.payload
    },
    // Clears conversation history when the drawer closes. Used in: pages/admin/contacts/Contacts.jsx.
    clearContactHistory: (state) => {
      state.history = []
      state.historyStatus = 'idle'
      state.historyContactId = null
    },
  },
  extraReducers: (builder) => {
    builder
      // Loading the contact list: loading -> succeeded (save list) or failed.
      // Only the newest request counts, so a slow answer for an older search text cannot replace a newer list.
      .addCase(fetchContacts.pending, (state, action) => {
        state.listRequestId = action.meta.requestId
        state.listSearch = state.search.trim()
        if (action.meta.arg?.append) state.loadingMore = true
        else if (state.status === 'idle') state.status = 'loading'
      })
      .addCase(fetchContacts.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.listRequestId) return
        const { contacts, hasMore, nextCursor, total } = action.payload
        state.status = 'succeeded'
        state.loadingMore = false
        state.hasMore = hasMore
        state.nextCursor = nextCursor ?? null
        // The server sends the total with the first page only; "load more" keeps the one already known.
        if (typeof total === 'number') state.total = total
        if (action.meta.arg?.append) {
          const known = new Set(state.contacts.map((contact) => contact.id))
          state.contacts.push(...contacts.filter((contact) => !known.has(contact.id)))
        } else {
          state.contacts = contacts
        }
      })
      .addCase(fetchContacts.rejected, (state, action) => {
        if (action.meta.requestId !== state.listRequestId) return
        // A quiet background read (pages/admin/contacts/Contacts.jsx) that fails keeps the list on screen.
        if (action.meta.arg?.quiet) return
        state.status = 'failed'
        state.loadingMore = false
      })
      // Saving a contact: toggle `saving` and upsert into the list (create at top, update in place).
      .addCase(saveContact.pending, (state) => {
        state.saving = true
      })
      .addCase(saveContact.fulfilled, (state, action) => {
        state.saving = false
        const index = state.contacts.findIndex((contact) => contact.id === action.payload.id)
        if (index === -1) {
          state.contacts.unshift(action.payload)
          state.total += 1
        } else {
          state.contacts[index] = action.payload
        }
      })
      .addCase(saveContact.rejected, (state) => {
        state.saving = false
      })
      // Deleting a contact: remove from the list.
      .addCase(deleteContact.pending, (state) => {
        state.deleting = true
      })
      .addCase(deleteContact.fulfilled, (state, action) => {
        state.deleting = false
        state.contacts = state.contacts.filter((contact) => contact.id !== action.payload.id)
        state.total = Math.max(0, state.total - 1)
        if (state.historyContactId === action.payload.id) {
          state.history = []
          state.historyStatus = 'idle'
          state.historyContactId = null
        }
      })
      .addCase(deleteContact.rejected, (state) => {
        state.deleting = false
      })
      // Conversation history for the open drawer.
      .addCase(fetchContactHistory.pending, (state, action) => {
        state.historyStatus = 'loading'
        state.historyContactId = action.meta.arg
        state.history = []
      })
      .addCase(fetchContactHistory.fulfilled, (state, action) => {
        state.historyStatus = 'succeeded'
        state.history = action.payload
      })
      .addCase(fetchContactHistory.rejected, (state, action) => {
        // Cancelled because another contact was opened: that contact's own request owns the state now.
        if (action.meta.aborted) return
        state.historyStatus = 'failed'
        state.history = []
      })
  },
})

export const { setContactSearch, clearContactHistory } = ContactSlice.actions
export default ContactSlice.reducer
