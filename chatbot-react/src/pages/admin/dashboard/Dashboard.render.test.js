// @vitest-environment jsdom
// Render tests for the admin dashboard in a real (jsdom) page: the loading placeholders, the "vs yesterday" lines of the cards, the
// Insights cards, the 7-day chart and channel share, the waiting-customers table and the Team table's search and sorting. The store is a small real Redux store; the team request and
// the Insights hook are replaced, so nothing goes to a server. Run with `npm test`.
import { configureStore } from '@reduxjs/toolkit'
import { createElement as h, act } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import 'locales/i18n'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// jsdom has no ResizeObserver; the chart only needs one that exists (it falls back to its own default width).
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
}

const team = [
  { id: 'a', name: 'Zoya Khan', role: 'agent' },
  { id: 'b', name: 'amit Rao', role: 'agent' },
  { id: 'c', name: 'Meera Das', role: 'agent' },
]

// What the replaced Insights hook answers; each test sets it.
const insights = { current: { report: null, loading: true, failed: false } }
// How many times "Export CSV" asked for the file.
const exportCalls = []

vi.mock('store/thunks/teamThunk', () => ({
  fetchTeam: () => () => ({ unwrap: () => Promise.resolve(team), abort: () => {} }),
}))
vi.mock('store/thunks/reportThunk', () => ({
  downloadInsightsCsv: (range) => () => {
    exportCalls.push(range)
    return { unwrap: () => Promise.resolve() }
  },
}))
vi.mock('store/thunks/conversationThunk', () => ({ fetchConversations: () => ({ type: 'x' }), fetchOverview: () => ({ type: 'y' }) }))
vi.mock('pages/admin/reports/useInsights', () => ({
  default: () => insights.current,
  presetRange: () => ({ from: '2026-03-01', to: '2026-03-07' }),
}))

const { default: Dashboard } = await import('./Dashboard')

const week = Array.from({ length: 7 }, (_, index) => ({ date: `2026-03-0${index + 1}`, created: index + 1, resolved: index, firstReplyMedian: null }))
// What Insights answers for the last 7 days (the parts the dashboard reads).
const reportOf = (extra = {}) => ({
  daily: week,
  totals: { conversations: 120, open: 14, resolved: 90, resolvedInRange: 88 },
  previous: { from: '2026-02-22', to: '2026-02-28', conversations: 100, resolvedInRange: 80, firstReplyMedian: 300, ratingAverage: 4.2 },
  firstReply: { median: 240, count: 60 },
  rating: { average: 4.6, count: 25 },
  channels: [
    { key: 'WhatsApp', label: 'WhatsApp', conversations: 60 },
    { key: 'Website', label: 'Website', conversations: 40 },
    { key: 'Email', label: 'Email', conversations: 20 },
  ],
  ...extra,
})
const waiting = [
  { id: 'c1', inbox: 'Email', contact: { name: 'Stitch', company: 'Google Labs' }, lastPublicMessage: { text: 'Got a product in market?', createdAt: Date.now() - 3600000 } },
  { id: 'c2', inbox: 'WhatsApp', contact: { name: 'Tara Lind' }, lastPublicMessage: { text: 'Payment failed three times', createdAt: Date.now() - 600000 } },
]
const overviewOf = (extra = {}) => ({
  open: 4,
  pending: 1,
  resolved: 30,
  resolvedToday: 3,
  unassigned: 1,
  unattended: 2,
  unassignedUnattended: 1,
  attention: waiting,
  workload: [
    { assigneeId: 'a', open: 3, unattended: 0 },
    { assigneeId: 'b', open: 7, unattended: 2 },
    { assigneeId: 'c', open: 5, unattended: 1 },
  ],
  performance: [
    { assigneeId: 'a', closedToday: 5, avgReplySeconds: 120, csat: 4.5 },
    { assigneeId: 'c', closedToday: 2, avgReplySeconds: 60, csat: null },
  ],
  trend: { created: { today: 9, yesterday: 6 }, resolved: { today: 3, yesterday: 5 } },
  ...extra,
})

let container
let root

/** Draws the dashboard with this store state and waits for the team to arrive. */
const mount = async ({ overview, status = 'succeeded' }) => {
  const store = configureStore({
    reducer: {
      auth: (state = { user: { id: 'admin-1', name: 'Atul Pandey' } }) => state,
      conversation: (state = { overview, status }) => state,
      teamPresence: (state = { byId: {} }) => state,
    },
  })
  await act(async () => {
    root.render(h(Provider, { store }, h(MemoryRouter, null, h(Dashboard))))
  })
}

const text = () => container.textContent
const names = () => [...container.querySelectorAll('.dash-team .dash-table tbody th .team-who > span:nth-child(2)')].map((node) => node.textContent.replace('(you)', '').trim())
const header = (label) => [...container.querySelectorAll('.th-sort')].find((button) => button.textContent.trim() === label)
const click = (element) => act(async () => element.click())
const type = (input, value) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  insights.current = { report: reportOf(), loading: false, failed: false }
  exportCalls.length = 0
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

describe('while the first numbers load', () => {
  test('shows grey placeholders as one loading status, and no cards or numbers yet', async () => {
    await mount({ overview: null, status: 'loading' })
    const status = container.querySelector('[role="status"][aria-busy="true"]')
    expect(status).not.toBeNull()
    expect(container.querySelectorAll('.kpi-card.is-skeleton')).toHaveLength(6)
    expect(container.querySelectorAll('button.kpi-card')).toHaveLength(0)
    expect(text()).not.toContain('Welcome back')
  })

  test('a failed first load still offers "Try again" instead of placeholders for ever', async () => {
    await mount({ overview: null, status: 'failed' })
    expect(text()).toContain('Could not load your inbox')
    expect(container.querySelector('.kpi-card.is-skeleton')).toBeNull()
  })
})

describe('the cards', () => {
  test('six cards; new today and resolved today say how they compare with yesterday', async () => {
    await mount({ overview: overviewOf() })
    expect(container.querySelectorAll('button.kpi-card')).toHaveLength(6)
    const trends = [...container.querySelectorAll('.kpi-trend')]
    expect(trends).toHaveLength(2)
    expect(trends[0].textContent).toContain('+3 vs yesterday')
    expect(trends[0].className).toContain('is-neutral')
    expect(trends[0].title).toContain('(+50%)')
    expect(trends[1].textContent).toContain('−2 vs yesterday')
    expect(trends[1].className).toContain('is-bad')
    expect(trends[1].title).toContain('(-40%)')
  })

  test('fewer resolved is amber, more is green, equal is a quiet "same"', async () => {
    await mount({ overview: overviewOf({ trend: { created: { today: 4, yesterday: 4 }, resolved: { today: 7, yesterday: 2 } } }) })
    const [created, resolved] = [...container.querySelectorAll('.kpi-trend')]
    expect(created.textContent).toContain('Same as yesterday')
    expect(resolved.className).toContain('is-good')
    expect(resolved.textContent).toContain('+5')
  })

  test('a server that sends no trend (older version) shows no trend lines and does not crash', async () => {
    await mount({ overview: overviewOf({ trend: undefined }) })
    expect(container.querySelectorAll('.kpi-trend')).toHaveLength(0)
    expect(container.querySelectorAll('button.kpi-card')).toHaveLength(6)
    expect(text()).toContain('New today')
  })
})

describe('the Insights cards', () => {
  test('four cards of the last 7 days, each against the 7 days before', async () => {
    await mount({ overview: overviewOf() })
    const cards = [...container.querySelectorAll('.dash-insights .dash-kpi')]
    expect(cards).toHaveLength(4)
    expect(cards[0].textContent).toContain('120')
    expect(cards[0].textContent).toContain('+20%')
    expect(cards[0].textContent).toContain('14 still open')
    expect(cards[1].textContent).toContain('4m')
    expect(cards[1].querySelector('.dash-delta').className).toContain('is-good')
    expect(cards[2].textContent).toContain('88')
    expect(cards[2].textContent).toContain('75% of new conversations')
    expect(cards[3].textContent).toContain('4.6 / 5')
    expect(cards[3].textContent).toContain('25 ratings')
  })

  test('a card with nothing earlier to compare with says so instead of showing a made-up change', async () => {
    insights.current = { report: reportOf({ previous: { from: 'a', to: 'b', conversations: 0, resolvedInRange: 0, firstReplyMedian: null, ratingAverage: null } }), loading: false, failed: false }
    await mount({ overview: overviewOf() })
    expect(container.querySelectorAll('.dash-delta.is-none')).toHaveLength(4)
  })

  test('without a rating the card shows a dash and a calm note', async () => {
    insights.current = { report: reportOf({ rating: { average: null, count: 0 } }), loading: false, failed: false }
    await mount({ overview: overviewOf() })
    const card = container.querySelectorAll('.dash-insights .dash-kpi')[3]
    expect(card.textContent).toContain('—')
    expect(card.textContent).toContain('No ratings yet')
  })

  test('while Insights loads there are four placeholders, and if it cannot load the row is simply not there', async () => {
    insights.current = { report: null, loading: true, failed: false }
    await mount({ overview: overviewOf() })
    expect(container.querySelector('.dash-insights')).toBeNull()
    await act(async () => root.unmount())
    root = createRoot(container)
    insights.current = { report: null, loading: false, failed: false }
    await mount({ overview: overviewOf() })
    expect(container.querySelector('.dash-insights')).toBeNull()
    expect(container.querySelectorAll('button.kpi-card')).toHaveLength(6)
  })
})

describe('the channels card', () => {
  test('one row per channel with its share and count, biggest first', async () => {
    await mount({ overview: overviewOf() })
    const rows = [...container.querySelectorAll('.share-list li')]
    expect(rows.map((row) => row.querySelector('.share-name').textContent)).toEqual(['WhatsApp', 'Website', 'Email'])
    expect(rows[0].textContent).toContain('50%')
    expect(rows[0].textContent).toContain('(60)')
    expect(rows[0].querySelector('.share-fill').style.width).toBe('50%')
  })

  test('says so when no conversation came in', async () => {
    insights.current = { report: reportOf({ channels: [] }), loading: false, failed: false }
    await mount({ overview: overviewOf() })
    expect(container.querySelector('.share-list')).toBeNull()
    expect(text()).toContain('No channels yet.')
  })

  test('Export CSV asks for the last 7 days once per click, and Detailed report goes to Insights', async () => {
    await mount({ overview: overviewOf() })
    const button = [...container.querySelectorAll('.dash-ghost')].find((node) => node.textContent.includes('Export CSV'))
    await click(button)
    expect(exportCalls).toEqual([{ from: '2026-03-01', to: '2026-03-07' }])
    expect(container.querySelector('a.dash-solid').getAttribute('href')).toBe('/dashboard/admin/reports')
  })
})

describe('the waiting customers table', () => {
  test('one row per customer with channel, how long, the last words and an Open button', async () => {
    await mount({ overview: overviewOf() })
    const rows = [...container.querySelectorAll('.attention-table tbody tr')]
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('Stitch')
    expect(rows[0].textContent).toContain('Google Labs')
    expect(rows[0].textContent).toContain('Email')
    expect(rows[0].textContent).toContain('Got a product in market?')
    expect(rows[0].querySelector('.attention-open').getAttribute('aria-label')).toBe('Open the conversation with Stitch')
    expect(rows[1].textContent).not.toContain('undefined')
  })

  test('with nobody waiting it says all caught up instead of an empty table', async () => {
    await mount({ overview: overviewOf({ attention: [] }) })
    expect(container.querySelector('.attention-table')).toBeNull()
    expect(text()).toContain('All caught up')
  })
})

describe('the 7-day chart', () => {
  test('draws the chart when the numbers are there', async () => {
    await mount({ overview: overviewOf() })
    expect(container.querySelector('.dash-chart .trend')).not.toBeNull()
    expect(text()).toContain('Last 7 days')
  })

  test('a placeholder while it loads, and a calm note (not an empty hole) when it could not load', async () => {
    insights.current = { report: null, loading: true, failed: false }
    await mount({ overview: overviewOf() })
    expect(container.querySelector('.dash-chart .skel-chart')).not.toBeNull()
    await act(async () => root.unmount())
    root = createRoot(container)
    insights.current = { report: null, loading: false, failed: false }
    await mount({ overview: overviewOf() })
    expect(container.querySelector('.dash-chart .trend')).toBeNull()
    expect(text()).toContain('The chart could not be loaded')
  })
})

describe('the Team table', () => {
  test('lists the teammates in the server order, with the unassigned row last', async () => {
    await mount({ overview: overviewOf() })
    expect(names()).toEqual(['Zoya Khan', 'amit Rao', 'Meera Das'])
    expect(container.querySelector('.dash-team .dash-table tbody tr:last-child th').textContent).toBe('Unassigned')
  })

  test('a number column sorts biggest first, then smallest first, then back to the server order', async () => {
    await mount({ overview: overviewOf() })
    await click(header('Open'))
    expect(names()).toEqual(['amit Rao', 'Meera Das', 'Zoya Khan'])
    expect(header('Open').closest('th').getAttribute('aria-sort')).toBe('descending')
    await click(header('Open'))
    expect(names()).toEqual(['Zoya Khan', 'Meera Das', 'amit Rao'])
    expect(header('Open').closest('th').getAttribute('aria-sort')).toBe('ascending')
    await click(header('Open'))
    expect(names()).toEqual(['Zoya Khan', 'amit Rao', 'Meera Das'])
    expect(header('Open').closest('th').getAttribute('aria-sort')).toBe('none')
  })

  test('the name column sorts A to Z ignoring letter case; a teammate with no figure stays last', async () => {
    await mount({ overview: overviewOf() })
    await click(header('Teammate'))
    expect(names()).toEqual(['amit Rao', 'Meera Das', 'Zoya Khan'])
    await click(header('CSAT'))
    expect(names()).toEqual(['Zoya Khan', 'amit Rao', 'Meera Das'])
  })

  test('the search narrows the list by name, hides the unassigned row, and says so when nobody matches', async () => {
    await mount({ overview: overviewOf() })
    const input = container.querySelector('.dash-search input')
    await type(input, 'MEE')
    expect(names()).toEqual(['Meera Das'])
    expect(container.querySelector('.dash-team .dash-table tbody').textContent).not.toContain('Unassigned')
    await type(input, 'zzz')
    expect(names()).toEqual([])
    expect(text()).toContain('No teammate matches “zzz”')
    await type(input, '')
    expect(names()).toHaveLength(3)
    expect(container.querySelector('.dash-team .dash-table tbody tr:last-child th').textContent).toBe('Unassigned')
  })

  test('the search and the sort work together', async () => {
    await mount({ overview: overviewOf() })
    await type(container.querySelector('.dash-search input'), 'a')
    await click(header('Open'))
    expect(names()).toEqual(['amit Rao', 'Meera Das', 'Zoya Khan'])
  })
})
