// Tests for the inbox state (store/slices/conversationSlice.js): the list arrives a page at a time and only the newest
// request counts, threads merge live messages with loaded pages, live pushes update the right conversation, and the
// selectors keep a conversation that changed live out of a filter it no longer matches. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import reducer, {
  conversationInitialState,
  pinConversation,
  removeConversation,
  selectActiveConversation,
  selectKnownTags,
  selectListKey,
  selectVisibleConversations,
  setAssigneeTab,
  setActiveConversation,
  setConversationSearch,
  setPriorityFilter,
  setSortBy,
  setStatusFilter,
  setTagFilter,
  upsertConversation,
} from 'store/slices/conversationSlice'
import { fetchConversations, fetchMessages, fetchOverview, sendMessage } from 'store/thunks/conversationThunk'

/** A conversation as the server sends it in the list (no messages, only a summary). */
const conversation = (id, extra = {}) => ({
  id,
  contact: { id: `c-${id}`, name: `Contact ${id}` },
  contactId: `c-${id}`,
  inbox: 'Website',
  status: 'open',
  assignee: null,
  labels: [],
  priority: 'none',
  unread: 0,
  messageCount: 1,
  lastMessageAt: 1000,
  lastMessage: { sender: 'contact', text: 'hi', isPrivate: false, createdAt: 1000 },
  ...extra,
})

/** A message as the server sends it. */
const message = (id, conversationId, createdAt, extra = {}) => ({ id, conversationId, sender: 'contact', text: id, isPrivate: false, createdAt, ...extra })

/** State after the given actions, starting from the initial state (or `from`). */
const run = (actions, from = conversationInitialState) => actions.reduce((state, action) => reducer(state, action), from)

/** A loaded list: the request started and its answer arrived. */
const loaded = (conversations, { hasMore = false, counts = { mine: 0, unassigned: 0, all: conversations.length }, requestId = 'r1' } = {}) =>
  run([fetchConversations.pending(requestId, undefined), fetchConversations.fulfilled({ conversations, hasMore, counts }, requestId, undefined)])

const root = (conversationState) => ({ conversation: conversationState })

describe('loading the list', () => {
  test('keeps the page, the tab counts and whether more pages follow; selects the first conversation', () => {
    const state = loaded([conversation('a'), conversation('b')], { hasMore: true, counts: { mine: 1, unassigned: 1, all: 2 } })
    expect(state.status).toBe('succeeded')
    expect(state.conversations.map((item) => item.id)).toEqual(['a', 'b'])
    expect(state.hasMore).toBe(true)
    expect(state.counts).toEqual({ mine: 1, unassigned: 1, all: 2 })
    expect(state.activeId).toBe('a')
  })

  test('the next page is added after the loaded ones, without repeating a conversation', () => {
    const first = loaded([conversation('a'), conversation('b')], { hasMore: true })
    const next = run(
      [fetchConversations.pending('r2', { append: true }), fetchConversations.fulfilled({ conversations: [conversation('b'), conversation('c')], hasMore: false, nextCursor: null }, 'r2', { append: true })],
      first,
    )
    expect(next.conversations.map((item) => item.id)).toEqual(['a', 'b', 'c'])
    expect(next.hasMore).toBe(false)
    expect(next.counts).toEqual(first.counts)
    expect(next.loadingMore).toBe(false)
  })

  test('an answer to an older request is ignored when a newer one was started', () => {
    const state = run([
      fetchConversations.pending('old', undefined),
      fetchConversations.pending('new', undefined),
      fetchConversations.fulfilled({ conversations: [conversation('new-one')], hasMore: false, counts: { mine: 0, unassigned: 0, all: 1 } }, 'new', undefined),
      fetchConversations.fulfilled({ conversations: [conversation('old-one')], hasMore: false, counts: { mine: 0, unassigned: 0, all: 1 } }, 'old', undefined),
    ])
    expect(state.conversations.map((item) => item.id)).toEqual(['new-one'])
  })

  test('remembers which filters the list was loaded for, so a changed filter is noticed', () => {
    const state = loaded([conversation('a')])
    const key = selectListKey(root(state))
    expect(state.listKey).toBe(key)
    expect(selectListKey(root(reducer(state, setStatusFilter('resolved'))))).not.toBe(key)
    expect(selectListKey(root(reducer(state, setConversationSearch('  refund ')))))
      .toBe(selectListKey(root(reducer(state, setConversationSearch('refund')))))
  })

  test('the open conversation is kept while it is on the page or pinned, else the first one is selected', () => {
    const base = loaded([conversation('a')])
    const reloaded = run([setActiveConversation('gone'), fetchConversations.pending('r3', undefined), fetchConversations.fulfilled({ conversations: [conversation('a')], hasMore: false, counts: base.counts }, 'r3', undefined)], base)
    expect(reloaded.activeId).toBe('a')
    const pinned = run([pinConversation(conversation('gone')), setActiveConversation('gone'), fetchConversations.pending('r2', undefined), fetchConversations.fulfilled({ conversations: [conversation('a')], hasMore: false, counts: base.counts }, 'r2', undefined)])
    expect(pinned.activeId).toBe('gone')
    expect(selectActiveConversation(root(pinned))?.id).toBe('gone')
  })
})

describe('threads', () => {
  const withThread = (messages, hasMore = false) =>
    run([fetchMessages.pending('m1', { conversationId: 'a' }), fetchMessages.fulfilled({ conversationId: 'a', messages, hasMore }, 'm1', { conversationId: 'a' })], loaded([conversation('a')]))

  test('the newest page is stored oldest first with whether older messages remain', () => {
    const state = withThread([message('m2', 'a', 2), message('m1', 'a', 1)], true)
    expect(state.threads.a.messages.map((item) => item.id)).toEqual(['m1', 'm2'])
    expect(state.threads.a.hasMore).toBe(true)
    expect(state.threads.a.status).toBe('succeeded')
  })

  test('an older page goes above the loaded messages and decides whether more remain', () => {
    const state = run(
      [fetchMessages.pending('m2', { conversationId: 'a', before: 'm3' }), fetchMessages.fulfilled({ conversationId: 'a', messages: [message('m1', 'a', 1), message('m2', 'a', 2)], hasMore: false }, 'm2', { conversationId: 'a', before: 'm3' })],
      withThread([message('m3', 'a', 3), message('m4', 'a', 4)], true),
    )
    expect(state.threads.a.messages.map((item) => item.id)).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(state.threads.a.hasMore).toBe(false)
  })

  test('a message that arrived live before the first page is kept when the page arrives', () => {
    const opened = run([fetchMessages.pending('m1', { conversationId: 'a' })], loaded([conversation('a')]))
    const live = reducer(opened, upsertConversation({ conversation: conversation('a'), message: message('m9', 'a', 9) }))
    expect(live.threads.a.messages.map((item) => item.id)).toEqual(['m9'])
    const done = reducer(live, fetchMessages.fulfilled({ conversationId: 'a', messages: [message('m8', 'a', 8), message('m9', 'a', 9)], hasMore: false }, 'm1', { conversationId: 'a' }))
    expect(done.threads.a.messages.map((item) => item.id)).toEqual(['m8', 'm9'])
  })

  test('a refresh that shares nothing with the loaded thread replaces it, so no gap hides in the middle', () => {
    const state = run(
      [fetchMessages.pending('m5', { conversationId: 'a' }), fetchMessages.fulfilled({ conversationId: 'a', messages: [message('m20', 'a', 20), message('m21', 'a', 21)], hasMore: true }, 'm5', { conversationId: 'a' })],
      withThread([message('m1', 'a', 1), message('m2', 'a', 2)]),
    )
    expect(state.threads.a.messages.map((item) => item.id)).toEqual(['m20', 'm21'])
    expect(state.threads.a.hasMore).toBe(true)
  })

  test('a refresh that overlaps only adds what is new', () => {
    const state = run(
      [fetchMessages.pending('m5', { conversationId: 'a' }), fetchMessages.fulfilled({ conversationId: 'a', messages: [message('m2', 'a', 2), message('m3', 'a', 3)], hasMore: true }, 'm5', { conversationId: 'a' })],
      withThread([message('m1', 'a', 1), message('m2', 'a', 2)], false),
    )
    expect(state.threads.a.messages.map((item) => item.id)).toEqual(['m1', 'm2', 'm3'])
    expect(state.threads.a.hasMore).toBe(false)
  })
})

describe('live pushes', () => {
  test('a new conversation goes to the top, a known one is replaced in place', () => {
    const state = run([upsertConversation({ conversation: conversation('c') }), upsertConversation({ conversation: conversation('a', { unread: 3 }) })], loaded([conversation('a'), conversation('b')]))
    expect(state.conversations.map((item) => item.id)).toEqual(['c', 'a', 'b'])
    expect(state.conversations.find((item) => item.id === 'a').unread).toBe(3)
  })

  test('while a search is typed a conversation that is not on the list is not added (it may not match)', () => {
    const state = run([setConversationSearch('refund'), upsertConversation({ conversation: conversation('new') })], loaded([conversation('a')]))
    expect(state.conversations.map((item) => item.id)).toEqual(['a'])
  })

  test('the message is added to a loaded thread once, and not to a thread nobody opened', () => {
    const opened = run([fetchMessages.pending('m1', { conversationId: 'a' }), fetchMessages.fulfilled({ conversationId: 'a', messages: [message('m1', 'a', 1)], hasMore: false }, 'm1', { conversationId: 'a' })], loaded([conversation('a'), conversation('b')]))
    const push = (state, id, convo) => reducer(state, upsertConversation({ conversation: conversation(convo), message: message(id, convo, 5) }))
    const once = push(push(opened, 'm5', 'a'), 'm5', 'a')
    expect(once.threads.a.messages.map((item) => item.id)).toEqual(['m1', 'm5'])
    expect(push(opened, 'm6', 'b').threads.b).toBeUndefined()
  })

  test('a delivery state change replaces the message instead of adding another', () => {
    const sent = message('m1', 'a', 1, { sender: 'agent', delivery: 'pending' })
    const opened = run([fetchMessages.pending('r', { conversationId: 'a' }), fetchMessages.fulfilled({ conversationId: 'a', messages: [sent], hasMore: false }, 'r', { conversationId: 'a' })], loaded([conversation('a')]))
    const done = reducer(opened, upsertConversation({ conversation: conversation('a'), message: { ...sent, delivery: 'failed', deliveryError: 'Not accepted' } }))
    expect(done.threads.a.messages).toHaveLength(1)
    expect(done.threads.a.messages[0]).toMatchObject({ delivery: 'failed', deliveryError: 'Not accepted' })
  })

  test('removing a conversation drops its thread and selects the next one', () => {
    const state = run([setActiveConversation('a'), removeConversation('a')], loaded([conversation('a'), conversation('b')]))
    expect(state.conversations.map((item) => item.id)).toEqual(['b'])
    expect(state.activeId).toBe('b')
  })
})

describe('sending a reply', () => {
  const opened = () =>
    run([fetchMessages.pending('r', { conversationId: 'a' }), fetchMessages.fulfilled({ conversationId: 'a', messages: [message('m1', 'a', 1)], hasMore: false }, 'r', { conversationId: 'a' })], loaded([conversation('a')]))
  const reply = message('m2', 'a', 2, { sender: 'agent', text: 'On it!', author: 'You' })

  test('the reply joins the thread and the conversation summary, and the draft is cleared', () => {
    const state = run([sendMessage.pending('s1', { conversationId: 'a' }), sendMessage.fulfilled({ conversationId: 'a', message: reply }, 's1', { conversationId: 'a' })], opened())
    expect(state.threads.a.messages.map((item) => item.id)).toEqual(['m1', 'm2'])
    expect(state.conversations[0].lastMessage.text).toBe('On it!')
    expect(state.conversations[0].messageCount).toBe(2)
    expect(state.sending).toBe(false)
  })

  test('when the live push already delivered the reply, the summary is not counted twice', () => {
    const pushed = reducer(opened(), upsertConversation({ conversation: conversation('a', { messageCount: 2 }), message: reply }))
    const state = reducer(pushed, sendMessage.fulfilled({ conversationId: 'a', message: reply }, 's1', { conversationId: 'a' }))
    expect(state.conversations[0].messageCount).toBe(2)
    expect(state.threads.a.messages).toHaveLength(2)
  })
})

describe('selectors', () => {
  const list = [
    conversation('a', { assignee: 'me', labels: ['vip'], priority: 'low', lastMessageAt: 3000 }),
    conversation('b', { assignee: null, labels: [], priority: 'urgent', lastMessageAt: 1000 }),
    conversation('c', { status: 'resolved', assignee: 'Rohan', labels: ['vip'], priority: 'none', lastMessageAt: 2000 }),
  ]
  const visible = (...actions) => selectVisibleConversations(root(run(actions, loaded(list)))).map((item) => item.id)

  test('lists the loaded conversations of the chosen status, newest first', () => {
    expect(visible(setStatusFilter('open'))).toEqual(['a', 'b'])
    expect(visible(setStatusFilter('all'))).toEqual(['a', 'c', 'b'])
    expect(visible(setStatusFilter('resolved'))).toEqual(['c'])
  })

  test('narrows by assignee tab, tag and urgency, and can put the most urgent first', () => {
    expect(visible(setStatusFilter('all'), setAssigneeTab('mine'))).toEqual(['a'])
    expect(visible(setStatusFilter('all'), setAssigneeTab('unassigned'))).toEqual(['b'])
    expect(visible(setStatusFilter('all'), setTagFilter('vip'))).toEqual(['a', 'c'])
    expect(visible(setStatusFilter('all'), setPriorityFilter('urgent'))).toEqual(['b'])
    expect(visible(setStatusFilter('all'), setSortBy('urgency'))).toEqual(['b', 'a', 'c'])
  })

  test('the tag list joins the tags in use everywhere (from the overview) with those of the loaded page', () => {
    const state = run([fetchOverview.fulfilled({ tags: ['billing', 'vip'], open: 3, withUnread: 1 }, 'o', undefined)], loaded(list))
    expect(selectKnownTags(root(state))).toEqual(['billing', 'vip'])
    expect(selectKnownTags(root(loaded([conversation('x', { labels: ['zeta', 'alpha'] })])))).toEqual(['alpha', 'zeta'])
  })
})
