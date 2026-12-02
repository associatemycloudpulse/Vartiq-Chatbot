// Tests for the Insights helpers (pages/admin/reports/insightFormat.js). Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { busiestSlots, channelParts, dayCount, deltaView, heatLevel, hourLabel, niceMax, periodTotals, sparkPoints, toMinutes, updatedLabel, weekRows } from './insightFormat'

describe('deltaView', () => {
  test('more volume is up and never judged', () => {
    expect(deltaView({ current: 120, previous: 100, neutral: true })).toEqual({ direction: 'up', tone: 'neutral', text: '+20%' })
  })

  test('for times, lower is good and higher is bad', () => {
    expect(deltaView({ current: 60, previous: 120, lowerIsBetter: true })).toEqual({ direction: 'down', tone: 'good', text: '-50%' })
    expect(deltaView({ current: 180, previous: 120, lowerIsBetter: true })).toEqual({ direction: 'up', tone: 'bad', text: '+50%' })
  })

  test('for things where more is better, up is good and down is bad', () => {
    expect(deltaView({ current: 12, previous: 10 }).tone).toBe('good')
    expect(deltaView({ current: 8, previous: 10 }).tone).toBe('bad')
  })

  test('no change is flat and neutral', () => {
    expect(deltaView({ current: 10, previous: 10 })).toEqual({ direction: 'flat', tone: 'neutral', text: '0%' })
  })

  test('ratings change in points, to one decimal', () => {
    expect(deltaView({ current: 4.6, previous: 4.3, unit: 'points' })).toEqual({ direction: 'up', tone: 'good', text: '+0.3' })
    expect(deltaView({ current: 4, previous: 4.5, unit: 'points' }).text).toBe('-0.5')
  })

  test('nothing to compare with gives nothing, instead of a made-up number', () => {
    expect(deltaView({ current: 5, previous: 0 })).toBeNull()
    expect(deltaView({ current: 5, previous: null })).toBeNull()
    expect(deltaView({ current: null, previous: 5 })).toBeNull()
  })
})

describe('heat grid', () => {
  test('levels are quarters of the busiest slot, 0 for an empty one', () => {
    expect([0, 1, 25, 26, 50, 51, 75, 76, 100].map((count) => heatLevel(count, 100))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4])
    expect(heatLevel(5, 0)).toBe(0)
  })

  test('rows run Monday to Sunday from the server\'s Sunday-first counts', () => {
    const hours = Array.from({ length: 7 }, (_, day) => Array(24).fill(day))
    expect(weekRows(hours).map((row) => [row.label, row.counts[0]])).toEqual([['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]])
  })

  test('lists the slots that saw a chat, busiest first and in week order on a tie', () => {
    const hours = Array.from({ length: 7 }, () => Array(24).fill(0))
    hours[0][10] = 2 // Sunday 10
    hours[1][9] = 5 // Monday 9
    hours[2][9] = 2 // Tuesday 9
    expect(busiestSlots(hours).map((slot) => [slot.label, slot.hour, slot.count])).toEqual([['Mon', 9, 5], ['Tue', 9, 2], ['Sun', 10, 2]])
    expect(busiestSlots(Array.from({ length: 7 }, () => Array(24).fill(0)))).toEqual([])
  })

  test('says hours the way people do', () => {
    expect([0, 1, 11, 12, 13, 23].map(hourLabel)).toEqual(['12 AM', '1 AM', '11 AM', '12 PM', '1 PM', '11 PM'])
  })
})

describe('channelParts', () => {
  const rows = (...pairs) => pairs.map(([key, conversations]) => ({ key, label: key, conversations }))

  test('gives each known channel its own fixed colour slot, biggest first, with shares', () => {
    const parts = channelParts(rows(['Messenger', 25], ['Website', 75]))
    expect(parts.map((part) => [part.key, part.slot, part.percent])).toEqual([['Website', 1, 75], ['Messenger', 2, 25]])
  })

  test('a channel keeps its colour whatever else is shown', () => {
    expect(channelParts(rows(['WhatsApp', 1]))[0].slot).toBe(channelParts(rows(['Website', 9], ['WhatsApp', 1])).find((part) => part.key === 'WhatsApp').slot)
  })

  test('folds channels without a colour into "Other"', () => {
    const parts = channelParts(rows(['Website', 6], ['Telegram', 3], ['Signal', 1]))
    expect(parts.map((part) => [part.label, part.value, part.slot])).toEqual([['Website', 6, 1], ['Other', 4, null]])
  })

  test('nothing to show for no conversations', () => {
    expect(channelParts([])).toEqual([])
  })
})

describe('small helpers', () => {
  test('says how fresh the numbers are', () => {
    const now = 1_000_000
    expect(updatedLabel(now - 2_000, now)).toBe('just now')
    expect(updatedLabel(now - 12_000, now)).toBe('12s ago')
    expect(updatedLabel(now - 3 * 60_000, now)).toBe('3 min ago')
    expect(updatedLabel(now - 2 * 3_600_000, now)).toBe('over an hour ago')
    expect(updatedLabel(now + 5_000, now)).toBe('just now')
  })

  test('counts days and minutes', () => {
    expect(dayCount(1)).toBe('1 day')
    expect(dayCount(30)).toBe('30 days')
    expect(toMinutes(90)).toBe(1.5)
    expect(toMinutes(null)).toBeNull()
  })

  test('sparkline points span the box, skip empty days and need two values for a line', () => {
    expect(sparkPoints([0, 10], 100, 20, 0)).toBe('0,20 100,0')
    expect(sparkPoints([5, null, 5], 100, 20, 0)).toBe('0,10 100,10')
    expect(sparkPoints([3], 100, 20)).toBe('')
    expect(sparkPoints([null, null], 100, 20)).toBe('')
  })
})

describe('niceMax and periodTotals', () => {
  test('the bar axis gets four whole-number steps that cover the biggest value', () => {
    expect(niceMax(0)).toEqual({ max: 4, step: 1 })
    expect(niceMax(7)).toEqual({ max: 8, step: 2 })
    expect(niceMax(23)).toEqual({ max: 40, step: 10 })
    expect(niceMax(280)).toEqual({ max: 400, step: 100 })
  })

  test('conversations are counted per six-hour part of the day, all weekdays together, and the busiest is marked', () => {
    const hours = Array.from({ length: 7 }, () => Array(24).fill(0))
    hours[1][10] = 3
    hours[2][11] = 1
    hours[0][2] = 1
    hours[6][19] = 1
    const parts = periodTotals(hours)
    expect(parts.map((part) => [part.id, part.count, part.percent, part.busiest])).toEqual([
      ['night', 1, 17, false],
      ['morning', 4, 67, true],
      ['afternoon', 0, 0, false],
      ['evening', 1, 17, false],
    ])
  })

  test('with no conversations nothing is marked busiest', () => {
    const parts = periodTotals(Array.from({ length: 7 }, () => Array(24).fill(0)))
    expect(parts.every((part) => !part.busiest && part.percent === 0)).toBe(true)
  })
})
