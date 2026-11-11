// Tests for the dashboard's Team table helpers and the "vs yesterday" figure. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { filterRows, nextSort, sortRows, trendOf } from './dashboardTable'

const rows = [
  { id: 'a', name: 'Zoya Khan', open: 3, unattended: 0, closedToday: 5, avgReplySeconds: 120, csat: 4.5 },
  { id: 'b', name: 'amit Rao', open: 7, unattended: 2, closedToday: null, avgReplySeconds: null, csat: null },
  { id: 'c', name: 'Meera Das', open: 3, unattended: 1, closedToday: 2, avgReplySeconds: 60, csat: 3.9 },
]
const ids = (list) => list.map((row) => row.id)

describe('filterRows', () => {
  test('matches part of a name in any letter case and ignores surrounding spaces', () => {
    expect(ids(filterRows(rows, '  AMIT '))).toEqual(['b'])
    expect(ids(filterRows(rows, 'a'))).toEqual(['a', 'b', 'c'])
    expect(ids(filterRows(rows, 'zzz'))).toEqual([])
  })
  test('empty or missing text keeps every row, in the same list', () => {
    expect(filterRows(rows, '')).toBe(rows)
    expect(filterRows(rows, undefined)).toBe(rows)
  })
})

describe('sortRows', () => {
  test('sorts names ignoring letter case, both ways', () => {
    expect(ids(sortRows(rows, { key: 'name', dir: 'asc' }))).toEqual(['b', 'c', 'a'])
    expect(ids(sortRows(rows, { key: 'name', dir: 'desc' }))).toEqual(['a', 'c', 'b'])
  })
  test('sorts numbers, and equal numbers keep their order', () => {
    expect(ids(sortRows(rows, { key: 'open', dir: 'desc' }))).toEqual(['b', 'a', 'c'])
    expect(ids(sortRows(rows, { key: 'open', dir: 'asc' }))).toEqual(['a', 'c', 'b'])
  })
  test('a row with no figure is last whichever way it is sorted', () => {
    expect(ids(sortRows(rows, { key: 'csat', dir: 'desc' }))).toEqual(['a', 'c', 'b'])
    expect(ids(sortRows(rows, { key: 'csat', dir: 'asc' }))).toEqual(['c', 'a', 'b'])
    expect(ids(sortRows(rows, { key: 'avgReplySeconds', dir: 'asc' }))).toEqual(['c', 'a', 'b'])
  })
  test('does not change the list it is given, and no or an unknown sort keeps the order', () => {
    const copy = [...rows]
    sortRows(rows, { key: 'open', dir: 'asc' })
    expect(rows).toEqual(copy)
    expect(sortRows(rows, null)).toBe(rows)
    expect(sortRows(rows, { key: 'role', dir: 'asc' })).toBe(rows)
  })
})

describe('nextSort', () => {
  test('a number column starts biggest first, flips, then goes back to the given order', () => {
    const first = nextSort(null, 'open')
    expect(first).toEqual({ key: 'open', dir: 'desc' })
    const second = nextSort(first, 'open')
    expect(second).toEqual({ key: 'open', dir: 'asc' })
    expect(nextSort(second, 'open')).toBeNull()
  })
  test('the name column starts A to Z and only flips', () => {
    const first = nextSort(null, 'name')
    expect(first).toEqual({ key: 'name', dir: 'asc' })
    expect(nextSort(first, 'name')).toEqual({ key: 'name', dir: 'desc' })
    expect(nextSort({ key: 'name', dir: 'desc' }, 'name')).toEqual({ key: 'name', dir: 'asc' })
  })
  test('another column starts fresh', () => {
    expect(nextSort({ key: 'open', dir: 'asc' }, 'csat')).toEqual({ key: 'csat', dir: 'desc' })
  })
})

describe('trendOf', () => {
  test('says up, down or the same, with the change in whole percent', () => {
    expect(trendOf(12, 10)).toEqual({ delta: 2, direction: 'up', percent: 20 })
    expect(trendOf(5, 8)).toEqual({ delta: -3, direction: 'down', percent: -38 })
    expect(trendOf(4, 4)).toEqual({ delta: 0, direction: 'flat', percent: 0 })
  })
  test('gives no percent when yesterday had none, and nothing when a number is missing', () => {
    expect(trendOf(3, 0)).toEqual({ delta: 3, direction: 'up', percent: null })
    expect(trendOf(0, 0)).toEqual({ delta: 0, direction: 'flat', percent: null })
    expect(trendOf(undefined, 2)).toBeNull()
    expect(trendOf(2, null)).toBeNull()
  })
})
