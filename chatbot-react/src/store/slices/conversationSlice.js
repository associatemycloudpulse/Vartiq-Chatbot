// Inbox state — `store.conversation`: one page of conversations at a time (the server filters, searches and pages them),
// the loaded threads, selected conversation, filters, reply draft, dashboard numbers and flags; plus inbox selectors.
// Imported by: store/rootReducer.js, store/store.js, components/sidebar/AppSidebar.jsx, pages/admin/inbox/*.
import { createSelector, createSlice } from '@reduxjs/toolkit'
import {
  assignConversation,
  changeConversationStatus,
  fetchConversations,
  fetchMessages,
  fetchOverview,
  markConversationRead,
  retryMessage,
  sendMessage,
  setConversationLabels,
  snoozeConversation,
  setConversationPriority,
} from 'store/thunks/conversationThunk'
import { PRIORITY_RANK } from 'utils/constants/constants'

// Starting inbox state. Used in: this file (initialState) and store/store.js (merged with saved state on reload).
export const conversationInitialState = {
  // Loaded conversations (summaries, no messages), in the server's order; `hasMore` = another page is waiting.
  conversations: [],
  hasMore: false,
  // Cursor the server gave for the page after the loaded ones (sent back as `before` by "Load more"); null when there is none.
  nextCursor: null,
  loadingMore: false,
  // Conversations per assignee tab for the current filters, from the server (it sends them with a list read from the start,
  // not with a "load more" page, which keeps these).
  counts: { mine: 0, unassigned: 0, all: 0 },
  // Which filters the loaded list was asked for, and the newest list request (older answers are ignored).
  listKey: '',
  listRequestId: null,
  // Threads by conversation id: { messages: [], hasMore, loaded, status: 'idle' | 'loading' | 'loadingMore' | 'failed' | 'succeeded' }.
  threads: {},
  // Dashboard / sidebar numbers over every conversation (null until loaded); see GET conversations/overview.
  overview: null,
  // The open conversation when it is not on a loaded page (opened from the dashboard).
  pinned: null,
  activeId: null,
  assigneeTab: 'all',
  statusFilter: 'open',
  // Extra list filters: one tag ('' = any) and an urgency ('all' or one level); list order 'recent' or 'urgency'.
  tagFilter: '',
  // Meta ad id ('' = any) from conversation.adReferral.adId.
  adFilter: '',
  // 'breached' = only conversations that are late against the SLA targets, '' = any.
  slaFilter: '',
  priorityFilter: 'all',
  sortBy: 'recent',
  search: '',
  draft: '',
  status: 'idle',
  sending: false,
  error: null,
  // Live presence per conversation id: teammates viewing it [{ id, name, typing: 'reply' | 'note' | null }]
  // and whether the customer is typing. Pushed by the server; never saved.
  presence: {},
  visitorTyping: {},
}

/**
 * String that changes whenever a filter, the sort or the search text changes: the loaded list is only valid for the
 * key it was requested with.
 * Used in: this file (fetchConversations.pending, selectListKey).
 */
const filterKey = (state) =>
  JSON.stringify([state.statusFilter, state.assigneeTab, state.tagFilter, state.adFilter, state.slaFilter, state.priorityFilter, state.sortBy, state.search.trim()])

/**
 * Replaces a conversation in the list (and the pinned one) with the server's copy (tags / urgency changes return the
 * whole conversation).
 * Used in: this file (setConversationLabels / setConversationPriority fulfilled, upsertConversation).
 */
const replaceConversation = (state, next) => {
  const index = state.conversations.findIndex((conversation) => conversation.id === next.id)
  if (index !== -1) state.conversations[index] = next
  if (state.pinned?.id === next.id) state.pinned = next
}

/**
 * Merges two lists of messages by id, oldest first (same time: lower id first).
 * Used in: this file (addToThread, fetchMessages fulfilled).
 */
const mergeMessages = (existing, incoming) => {
  const byId = new Map(existing.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
}

/**
 * Puts a message that arrived live (or was just sent) into its thread when that thread is loaded. A message already
 * there is replaced by the newer copy (its delivery state changes from pending to sent / failed).
 * Returns true when the message was new to the thread.
 * Used in: this file (upsertConversation, sendMessage / retryMessage fulfilled).
 */
const addToThread = (state, message) => {
  const thread = state.threads[message.conversationId]
  if (!thread) return false
  const isNew = !thread.messages.some((item) => item.id === message.id)
  thread.messages = mergeMessages(thread.messages, [message])
  return isNew
}

/**
 * Updates a conversation's message summary for a message the server has not pushed back yet (offline fallback).
 * Used in: this file (sendMessage fulfilled).
 */
const applyMessage = (conversation, message) => {
  const summary = { sender: message.sender, text: message.text.slice(0, 200), isPrivate: message.isPrivate, createdAt: message.createdAt }
  conversation.messageCount = (conversation.messageCount ?? 0) + 1
  conversation.firstMessage ??= summary
  conversation.lastMessage = summary
  if (!message.isPrivate) {
    conversation.lastPublicMessage = summary
    conversation.lastMessageAt = message.createdAt
  }
}

/**
 * Returns the conversation with the given id from slice state (or undefined).
 * Used in: this file (setActiveConversation, sendMessage / changeConversationStatus / assignConversation fulfilled).
 */
const findConversation = (state, id) =>
  state.conversations.find((conversation) => conversation.id === id) ?? (state.pinned?.id === id ? state.pinned : undefined)

/**
 * Conversation slice. Read in layouts/AdminLayout.jsx (`status`), pages/admin/inbox/Conversations.jsx,
 * ConversationList.jsx, ConversationThread.jsx (`draft`, `sending`) and ContactPanel.jsx (`conversations`).
 */
const ConversationSlice = createSlice({
  name: 'conversation',
  initialState: conversationInitialState,
  reducers: {
    // Opens a conversation: sets activeId and clears the reply draft (Conversations.jsx then marks it read).
    // Used in: pages/admin/inbox/Conversations.jsx (clicking a conversation in the list).
    setActiveConversation: (state, action) => {
      state.activeId = action.payload
      state.draft = ''
    },
    // Switches the Mine / Unassigned / All tab. Used in: pages/admin/inbox/ConversationList.jsx (tab buttons).
    setAssigneeTab: (state, action) => {
      state.assigneeTab = action.payload
    },
    // Sets the status filter (open / resolved / all). Used in: pages/admin/inbox/ConversationList.jsx (status select).
    setStatusFilter: (state, action) => {
      state.statusFilter = action.payload
    },
    // Stores the inbox search text. Used in: pages/admin/inbox/ConversationList.jsx (search input).
    setConversationSearch: (state, action) => {
      state.search = action.payload
    },
    // Tag / urgency filters and list order. Used in: pages/admin/inbox/ConversationList.jsx (filter row).
    setTagFilter: (state, action) => {
      state.tagFilter = action.payload
    },
    setAdFilter: (state, action) => {
      state.adFilter = action.payload
    },
    setSlaFilter: (state, action) => {
      state.slaFilter = action.payload
    },
    setPriorityFilter: (state, action) => {
      state.priorityFilter = action.payload
    },
    setSortBy: (state, action) => {
      state.sortBy = action.payload
    },
    // Teammates viewing / typing in a conversation ({ conversationId, viewers }).
    // Used in: layouts/AdminLayout.jsx (socket 'conversation:presence').
    setPresence: (state, action) => {
      const { conversationId, viewers } = action.payload
      state.presence[conversationId] = viewers
    },
    // Customer typing state ({ conversationId, typing }). Used in: layouts/AdminLayout.jsx (socket 'conversation:visitor-typing').
    setVisitorTyping: (state, action) => {
      const { conversationId, typing } = action.payload
      state.visitorTyping[conversationId] = typing
    },
    // Stores the reply box text. Used in: pages/admin/inbox/ConversationThread.jsx (reply textarea).
    setDraft: (state, action) => {
      state.draft = action.payload
    },
    // Keeps a conversation that is not on a loaded page (opened from the dashboard) so it can be shown and acted on.
    // Used in: pages/admin/dashboard/Dashboard.jsx ("Needs attention" rows).
    pinConversation: (state, action) => {
      state.pinned = action.payload
    },
    // Adds or replaces a conversation pushed live by the server (new website chat, customer message, teammate reply,
    // status / assignee change), with the new message when there is one. While a search is active a new conversation
    // is not added (it may not match); the list is refreshed from the server a moment later anyway.
    // Used in: layouts/AdminLayout.jsx (socket 'conversation:upsert').
    upsertConversation: (state, action) => {
      const { conversation, message } = action.payload
      const exists = state.conversations.some((item) => item.id === conversation.id)
      if (exists) replaceConversation(state, conversation)
      else if (!state.search.trim()) state.conversations.unshift(conversation)
      if (state.pinned?.id === conversation.id) state.pinned = conversation
      if (message) addToThread(state, message)
      if (!state.activeId) state.activeId = conversation.id
    },
    // Drops a conversation the signed-in agent can no longer access (reassigned to a teammate); selects the
    // next one if it was open. Used in: layouts/AdminLayout.jsx (socket 'conversation:remove').
    removeConversation: (state, action) => {
      state.conversations = state.conversations.filter((conversation) => conversation.id !== action.payload)
      if (state.pinned?.id === action.payload) state.pinned = null
      delete state.threads[action.payload]
      if (state.activeId === action.payload) {
        state.activeId = state.conversations[0]?.id ?? null
        state.draft = ''
      }
    },
  },
  extraReducers: (builder) => {
    builder
      // Loading conversations: only the newest request counts (answers to older filters are dropped). A page
      // that continues the list is added to it, any other answer replaces it. The selected conversation is kept when
      // it is still there (or pinned), else the first one is selected.
      // Only the first load flips status to 'loading' so background refreshes (filters / reconnect) do not flash a spinner.
      .addCase(fetchConversations.pending, (state, action) => {
        state.listRequestId = action.meta.requestId
        state.listKey = filterKey(state)
        if (action.meta.arg?.append) state.loadingMore = true
        else if (state.status === 'idle') state.status = 'loading'
      })
      .addCase(fetchConversations.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.listRequestId) return
        const { conversations, hasMore, nextCursor, counts } = action.payload
        state.status = 'succeeded'
        state.loadingMore = false
        state.hasMore = hasMore
        state.nextCursor = nextCursor ?? null
        if (counts) state.counts = counts
        if (action.meta.arg?.append) {
          const known = new Set(state.conversations.map((conversation) => conversation.id))
          state.conversations.push(...conversations.filter((conversation) => !known.has(conversation.id)))
        } else {
          state.conversations = conversations
        }
        const stillThere = state.conversations.some((conversation) => conversation.id === state.activeId) || state.pinned?.id === state.activeId
        if (!stillThere) state.activeId = state.conversations[0]?.id ?? null
      })
      .addCase(fetchConversations.rejected, (state, action) => {
        if (action.meta.requestId !== state.listRequestId) return
        state.status = 'failed'
        state.loadingMore = false
        state.error = action.payload
      })
      // A page of a thread: the newest page when it is opened (merged with anything that arrived live), or an older
      // page above the loaded ones. A refresh that shares no message with the loaded thread replaces it, so a gap
      // (messages missed while offline) never hides in the middle.
      .addCase(fetchMessages.pending, (state, action) => {
        const { conversationId, before } = action.meta.arg
        const thread = (state.threads[conversationId] ??= { messages: [], hasMore: false, loaded: false, status: 'idle' })
        thread.status = before ? 'loadingMore' : 'loading'
      })
      .addCase(fetchMessages.fulfilled, (state, action) => {
        const { conversationId, messages, hasMore } = action.payload
        const thread = state.threads[conversationId]
        if (!thread) return
        const known = new Set(thread.messages.map((message) => message.id))
        const overlaps = messages.some((message) => known.has(message.id))
        if (action.meta.arg.before) {
          thread.messages = mergeMessages(thread.messages, messages)
          thread.hasMore = hasMore
        } else if (!thread.loaded || !overlaps) {
          thread.messages = mergeMessages(!thread.loaded ? thread.messages : [], messages)
          thread.hasMore = hasMore
        } else {
          thread.messages = mergeMessages(thread.messages, messages)
        }
        thread.loaded = true
        thread.status = 'succeeded'
      })
      .addCase(fetchMessages.rejected, (state, action) => {
        const thread = state.threads[action.meta.arg.conversationId]
        if (!thread) return
        // Cancelled because another conversation was opened: not a failure, it loads again when reopened.
        if (action.meta.aborted) thread.status = thread.loaded ? 'succeeded' : 'idle'
        else thread.status = 'failed'
      })
      .addCase(fetchOverview.fulfilled, (state, action) => {
        state.overview = action.payload
      })
      // Sending a reply/note: toggle `sending`, then append the message (unless the live update already added it) and clear the draft.
      .addCase(sendMessage.pending, (state) => {
        state.sending = true
      })
      .addCase(sendMessage.fulfilled, (state, action) => {
        state.sending = false
        state.draft = ''
        const { message } = action.payload
        const conversation = findConversation(state, action.payload.conversationId)
        // The live push may already have added it; otherwise the thread and the summary are updated here.
        if (addToThread(state, message) && conversation) applyMessage(conversation, message)
      })
      // Retry: the message goes back to 'pending' at once; Meta's answer arrives as a live push.
      .addCase(retryMessage.fulfilled, (state, action) => {
        addToThread(state, action.payload.message)
      })
      .addCase(sendMessage.rejected, (state, action) => {
        state.sending = false
        state.error = action.payload
      })
      // Mark read: clear the unread badge right away.
      .addCase(markConversationRead.pending, (state, action) => {
        const conversation = findConversation(state, action.meta.arg)
        if (conversation) conversation.unread = 0
      })
      // Resolve / reopen: update the conversation's status.
      .addCase(changeConversationStatus.fulfilled, (state, action) => {
        const conversation = findConversation(state, action.payload.id)
        if (conversation) conversation.status = action.payload.status
      })
      // Assign: update the conversation's assignee ('me' or another teammate's name).
      .addCase(assignConversation.fulfilled, (state, action) => {
        const conversation = findConversation(state, action.payload.id)
        if (conversation) conversation.assignee = action.payload.assignee
      })
      // Tags / urgency: the server returns the updated conversation.
      .addCase(setConversationLabels.fulfilled, (state, action) => replaceConversation(state, action.payload))
      .addCase(setConversationPriority.fulfilled, (state, action) => replaceConversation(state, action.payload))
      // Snooze: the server returns the updated conversation (status 'snoozed' with snoozedUntil).
      .addCase(snoozeConversation.fulfilled, (state, action) => replaceConversation(state, action.payload))
  },
})

/**
 * Timestamp of the conversation's latest public message (0 if none), for sorting newest first.
 * Used in: this file (selectVisibleConversations sort).
 */
const lastActivity = (conversation) => conversation.lastMessageAt ?? conversation.lastMessage?.createdAt ?? 0

/**
 * Checks if a conversation belongs to an assignee tab: 'mine', 'unassigned' or anything else = all.
 * Used in: this file (selectVisibleConversations).
 */
const matchesTab = (conversation, tab) => {
  if (tab === 'mine') return conversation.assignee === 'me'
  if (tab === 'unassigned') return !conversation.assignee
  return true
}

/**
 * Key of the filters the list should be loaded for (see `listKey` in the state).
 * Used in: pages/admin/inbox/ConversationList.jsx (reloads the list when it differs from the loaded one).
 */
export const selectListKey = (state) => filterKey(state.conversation)

/**
 * Memoized selector: the loaded conversations that still match the filters, in list order. The server already
 * filtered and sorted the page; this keeps a conversation that changed live (resolved, reassigned, re-tagged) from
 * showing under a filter it no longer matches until the next refresh. Text search is done by the server only.
 * Used in: pages/admin/inbox/ConversationList.jsx (conversation list).
 */
export const selectVisibleConversations = createSelector(
  [
    (state) => state.conversation.conversations,
    (state) => state.conversation.statusFilter,
    (state) => state.conversation.assigneeTab,
    (state) => state.conversation.tagFilter,
    (state) => state.conversation.adFilter,
    (state) => state.conversation.priorityFilter,
    (state) => state.conversation.sortBy,
  ],
  (conversations, statusFilter, assigneeTab, tagFilter, adFilter, priorityFilter, sortBy) => {
    const urgency = (conversation) => PRIORITY_RANK[conversation.priority] ?? 0
    return conversations
      .filter((conversation) => statusFilter === 'all' || conversation.status === statusFilter)
      .filter((conversation) => matchesTab(conversation, assigneeTab))
      .filter((conversation) => !tagFilter || conversation.labels.includes(tagFilter))
      .filter((conversation) => !adFilter || conversation.adReferral?.adId === adFilter)
      .filter((conversation) => priorityFilter === 'all' || (conversation.priority ?? 'none') === priorityFilter)
      .sort((a, b) => (sortBy === 'urgency' ? urgency(b) - urgency(a) : 0) || lastActivity(b) - lastActivity(a))
  },
)

/**
 * Memoized selector: every tag in use (from the server's overview) plus the tags of the loaded conversations, sorted
 * (options for the tag filter and tag editor).
 * Used in: pages/admin/inbox/ConversationList.jsx, pages/admin/inbox/ContactPanel.jsx.
 */
export const selectKnownTags = createSelector(
  [(state) => state.conversation.conversations, (state) => state.conversation.overview?.tags],
  (conversations, tags) => [...new Set([...(tags ?? []), ...conversations.flatMap((conversation) => conversation.labels)])].sort(),
)

/**
 * Memoized selector: every Meta ad that brought conversations in ({ adId, adTitle }), from the server's overview plus
 * the loaded conversations, most conversations first (options for the ad filter).
 * Used in: pages/admin/inbox/ConversationList.jsx.
 */
export const selectKnownAds = createSelector(
  [(state) => state.conversation.conversations, (state) => state.conversation.overview?.ads],
  (conversations, ads) => {
    const byId = new Map((ads ?? []).map((ad) => [ad.adId, ad]))
    for (const { adReferral } of conversations) {
      if (adReferral?.adId && !byId.has(adReferral.adId)) byId.set(adReferral.adId, { adId: adReferral.adId, adTitle: adReferral.adTitle })
    }
    return [...byId.values()]
  },
)

/**
 * The SLA targets and how many conversations are late now, from the server's overview ({ enabled, firstResponseMinutes,
 * resolutionMinutes, breached }), or null until it loads.
 * Used in: pages/admin/inbox/ConversationList.jsx, ConversationThread.jsx.
 */
export const selectSla = (state) => state.conversation.overview?.sla ?? null

/**
 * Number of conversations per assignee tab for the current filters ({ mine, unassigned, all }), from the server.
 * Used in: pages/admin/inbox/ConversationList.jsx (tab count badges).
 */
export const selectTabCounts = (state) => state.conversation.counts

/**
 * Memoized selector: the currently selected conversation object (or null), from the loaded list or the pinned one.
 * Used in: pages/admin/inbox/Conversations.jsx (passes it to the thread and contact panel).
 */
export const selectActiveConversation = createSelector(
  [(state) => state.conversation.conversations, (state) => state.conversation.activeId, (state) => state.conversation.pinned],
  (conversations, activeId, pinned) =>
    conversations.find((conversation) => conversation.id === activeId) ?? (pinned?.id === activeId ? pinned : null),
)

/**
 * Number of open conversations (all of them, not just the loaded page), from the server's overview.
 * Used in: components/sidebar/AppSidebar.jsx (badge on the Conversations menu item).
 */
export const selectOpenCount = (state) => state.conversation.overview?.open ?? 0

/**
 * Number of open or pending conversations with customer messages nobody has read yet, from the server's overview.
 * Used in: layouts/AdminLayout.jsx (the number in the browser tab's title).
 */
export const selectUnreadCount = (state) => state.conversation.overview?.withUnread ?? 0

export const {
  setActiveConversation,
  setAssigneeTab,
  setStatusFilter,
  setConversationSearch,
  setTagFilter,
  setAdFilter,
  setSlaFilter,
  setPriorityFilter,
  setSortBy,
  setPresence,
  setVisitorTyping,
  setDraft,
  pinConversation,
  upsertConversation,
  removeConversation,
} = ConversationSlice.actions
export default ConversationSlice.reducer
