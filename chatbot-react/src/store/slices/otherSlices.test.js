// Tests for the contacts, help center and auth slices: paging and stale answers of the contact list, categories /
// views / feedback of the help center, and the signed-in flag (no token is ever kept in the state). Run with `npm test`.
import { describe, expect, test } from 'vitest'
import authReducer, { authInitialState, logout, sessionStarted } from 'store/slices/authSlice'
import contactReducer, { setContactSearch } from 'store/slices/contactSlice'
import helpCenterReducer from 'store/slices/helpCenterSlice'
import { fetchSession } from 'store/thunks/authThunk'
import { deleteContact, fetchContacts, saveContact } from 'store/thunks/contactThunk'
import {
  changeArticleStatus,
  deleteArticle,
  deleteCategory,
  fetchArticles,
  recordArticleView,
  saveCategory,
  sendArticleFeedback,
} from 'store/thunks/helpCenterThunk'

const run = (reducer, initial, actions) => actions.reduce((state, action) => reducer(state, action), initial)
const init = (reducer) => reducer(undefined, { type: '@@init' })

describe('contacts', () => {
  const contact = (id) => ({ id, name: `Person ${id}`, email: `${id}@x.io` })
  const page = (contacts, { hasMore = false, total = contacts.length, requestId = 'r1', arg } = {}) => [
    fetchContacts.pending(requestId, arg),
    fetchContacts.fulfilled({ contacts, hasMore, total }, requestId, arg),
  ]

  test('the first page, the total and whether more follow are stored', () => {
    const state = run(contactReducer, init(contactReducer), page([contact('a'), contact('b')], { hasMore: true, total: 7 }))
    expect(state.contacts.map((item) => item.id)).toEqual(['a', 'b'])
    expect(state.hasMore).toBe(true)
    expect(state.total).toBe(7)
    expect(state.status).toBe('succeeded')
  })

  test('the next page is added without repeating anyone', () => {
    const first = run(contactReducer, init(contactReducer), page([contact('a'), contact('b')], { hasMore: true, total: 3 }))
    const next = run(contactReducer, first, page([contact('b'), contact('c')], { total: 3, requestId: 'r2', arg: { append: true } }))
    expect(next.contacts.map((item) => item.id)).toEqual(['a', 'b', 'c'])
    expect(next.hasMore).toBe(false)
  })

  test('an answer for an older search is ignored once a newer one was asked', () => {
    const typed = reducer(contactReducer, init(contactReducer), setContactSearch('ann'))
    const state = run(contactReducer, typed, [
      fetchContacts.pending('old', undefined),
      fetchContacts.pending('new', undefined),
      fetchContacts.fulfilled({ contacts: [contact('ann')], hasMore: false, total: 1 }, 'new', undefined),
      fetchContacts.fulfilled({ contacts: [contact('zed')], hasMore: false, total: 1 }, 'old', undefined),
    ])
    expect(state.contacts.map((item) => item.id)).toEqual(['ann'])
    expect(state.listSearch).toBe('ann')
  })

  test('saving a new contact adds it on top and counts it; deleting removes it and counts down', () => {
    const loaded = run(contactReducer, init(contactReducer), page([contact('a')]))
    const added = reducer(contactReducer, loaded, saveContact.fulfilled(contact('n'), 's', {}))
    expect(added.contacts.map((item) => item.id)).toEqual(['n', 'a'])
    expect(added.total).toBe(2)
    const renamed = reducer(contactReducer, added, saveContact.fulfilled({ ...contact('a'), name: 'Renamed' }, 's2', {}))
    expect(renamed.total).toBe(2)
    expect(renamed.contacts.find((item) => item.id === 'a').name).toBe('Renamed')
    const removed = reducer(contactReducer, renamed, deleteContact.fulfilled({ id: 'n' }, 'd', 'n'))
    expect(removed.contacts.map((item) => item.id)).toEqual(['a'])
    expect(removed.total).toBe(1)
  })
})

describe('help center', () => {
  const article = (id, extra = {}) => ({ id, slug: id, title: id, categoryId: 'billing', status: 'published', views: 0, helpful: 0, notHelpful: 0, ...extra })
  const loaded = () =>
    run(helpCenterReducer, init(helpCenterReducer), [
      fetchArticles.pending('r'),
      fetchArticles.fulfilled({ categories: [{ id: 'billing', name: 'Billing' }], articles: [article('plans'), article('draft', { status: 'draft' })] }, 'r'),
    ])

  test('categories are added at the end, renamed in place and removed', () => {
    const added = reducer(helpCenterReducer, loaded(), saveCategory.fulfilled({ id: 'teams', name: 'Teams' }, 's', {}))
    expect(added.categories.map((item) => item.id)).toEqual(['billing', 'teams'])
    const renamed = reducer(helpCenterReducer, added, saveCategory.fulfilled({ id: 'teams', name: 'Team tools' }, 's2', {}))
    expect(renamed.categories.map((item) => item.name)).toEqual(['Billing', 'Team tools'])
    expect(reducer(helpCenterReducer, renamed, deleteCategory.fulfilled({ id: 'teams' }, 'd', { id: 'teams' })).categories).toHaveLength(1)
  })

  test('an article can be deleted and archived', () => {
    const archived = reducer(helpCenterReducer, loaded(), changeArticleStatus.fulfilled({ id: 'plans', status: 'archived' }, 'a', {}))
    expect(archived.articles.find((item) => item.id === 'plans').status).toBe('archived')
    const deleted = reducer(helpCenterReducer, archived, deleteArticle.fulfilled({ id: 'plans' }, 'd', { articleId: 'plans' }))
    expect(deleted.articles.map((item) => item.id)).toEqual(['draft'])
  })

  test('a counted view or vote shows on the article; an uncounted one changes nothing', () => {
    const counted = reducer(helpCenterReducer, loaded(), recordArticleView.fulfilled({ counted: true }, 'v', { slug: 'plans' }))
    expect(counted.articles.find((item) => item.id === 'plans').views).toBe(1)
    const again = reducer(helpCenterReducer, counted, recordArticleView.fulfilled({ counted: false }, 'v2', { slug: 'plans' }))
    expect(again.articles.find((item) => item.id === 'plans').views).toBe(1)

    const up = reducer(helpCenterReducer, loaded(), sendArticleFeedback.fulfilled({ counted: true }, 'f', { slug: 'plans', helpful: true }))
    const down = reducer(helpCenterReducer, up, sendArticleFeedback.fulfilled({ counted: true }, 'f2', { slug: 'plans', helpful: false }))
    expect(down.articles.find((item) => item.id === 'plans')).toMatchObject({ helpful: 1, notHelpful: 1 })
  })
})

describe('auth', () => {
  const user = { id: 'u1', name: 'Atul', role: 'admin' }

  test('a sign-in marks the session signed in and keeps the user, but never a token', () => {
    const state = reducer(authReducer, authInitialState, sessionStarted(user))
    expect(state.signedIn).toBe(true)
    expect(state.user).toEqual(user)
    expect(state.sessionChecked).toBe(true)
    expect(JSON.stringify(state)).not.toContain('secret-jwt')
  })

  test('the saved role is only a hint: a failed first session check drops it', () => {
    const saved = { ...authInitialState, user, signedIn: true }
    const failed = reducer(authReducer, saved, fetchSession.rejected(new Error('offline'), 'r'))
    expect(failed).toEqual(authInitialState)
    expect(failed.user).toBeNull()
    expect(failed.signedIn).toBe(false)
  })

  test('a confirmed session is kept when a later refresh fails; logout resets everything', () => {
    const confirmed = reducer(authReducer, { ...authInitialState, user, signedIn: true }, fetchSession.fulfilled({ user }, 'r1'))
    expect(confirmed.sessionChecked).toBe(true)
    const refreshFailed = reducer(authReducer, confirmed, fetchSession.rejected(new Error('offline'), 'r2'))
    expect(refreshFailed.user).toEqual(user)
    expect(refreshFailed.signedIn).toBe(true)
    expect(reducer(authReducer, refreshFailed, logout())).toEqual(authInitialState)
  })
})

/**
 * Small helper so a reducer is called the same way everywhere above: reducer(slice, state, action).
 * Used in: this file (the tests).
 */
function reducer(slice, state, action) {
  return slice(state, action)
}
