// Render tests for the Insights charts: each component is drawn to HTML with data shaped like the server's answer, to catch
// broken geometry (NaN), missing legends, wrong gaps for days without a value and missing table views. Run with `npm test`.
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import ChannelMix from './ChannelMix'
import HoursHeatmap from './HoursHeatmap'
import PeriodCards from './PeriodCards'
import Sparkline from './Sparkline'
import TrendChart from './TrendChart'
import VolumeBars from './VolumeBars'

const day = (n, created, resolved, firstReplyMedian = null) => ({ date: `2026-03-${String(n).padStart(2, '0')}`, created, resolved, firstReplyMedian })
const html = (element) => renderToStaticMarkup(element)
const count = (text, pattern) => (text.match(pattern) ?? []).length

describe('TrendChart', () => {
  const days = [day(1, 2, 1), day(2, 5, 3), day(3, 0, 4), day(4, 8, 2)]

  test('two series: two lines, a legend naming both, end labels and a table view with every day', () => {
    const out = html(h(TrendChart, { days, ariaLabel: 'New and resolved' }))
    expect(out).not.toContain('NaN')
    expect(count(out, /<polyline/g)).toBe(2)
    expect(out).toContain('New conversations')
    expect(out).toContain('Resolved')
    expect(count(out, /<tbody>[\s\S]*<\/tbody>/g)).toBe(1)
    expect(count(out, /<tr>/g)).toBe(1 + days.length)
    expect(out).toContain('New and resolved, 4 days')
  })

  test('one series needs no legend box, and an area sits under it', () => {
    const series = [{ key: 'median', label: 'Median first reply', short: '', className: 'isSeries7' }]
    const out = html(h(TrendChart, { days: days.map((d) => ({ date: d.date, median: 3.5 })), series, area: true, unit: 'minutes', format: (v) => `${v} min` }))
    expect(out).not.toContain('trendLegend')
    expect(out).toContain('trendArea')
    expect(out).toContain('minutes')
    expect(out).toContain('3.5 min')
  })

  test('a day without a value leaves a gap, a lone day is a dot, and the table shows a dash', () => {
    const series = [{ key: 'median', label: 'Median first reply', short: '', className: 'isSeries7' }]
    const data = [1, 2, 3, 4, 5].map((n) => ({ date: `2026-03-0${n}`, median: [2, 3, null, 4, null][n - 1] }))
    const out = html(h(TrendChart, { days: data, series, format: (v) => `${v} min` }))
    expect(out).not.toContain('NaN')
    expect(count(out, /<polyline/g)).toBe(1) // days 1-2 are joined; day 4 stands alone
    expect(out).toContain('—')
    // the lone day 4 is a dot of its own (plus the end dot, which is skipped because the last day has no value)
    expect(count(out, /<circle/g)).toBe(1)
  })

  test('a chart with no values at all still draws a ruler without errors', () => {
    const series = [{ key: 'median', label: 'Median first reply', short: '', className: 'isSeries7' }]
    const out = html(h(TrendChart, { days: [1, 2, 3].map((n) => ({ date: `2026-03-0${n}`, median: null })), series }))
    expect(out).not.toContain('NaN')
    expect(count(out, /<polyline/g)).toBe(0)
  })

  test('a single day does not divide by zero', () => {
    expect(html(h(TrendChart, { days: [day(1, 3, 1)] }))).not.toContain('NaN')
  })
})

describe('HoursHeatmap', () => {
  const empty = () => Array.from({ length: 7 }, () => Array(24).fill(0))

  test('draws 7 x 24 cells, names the busiest slot and lists the slots in a table view', () => {
    const hours = empty()
    hours[1][9] = 8 // Monday 9 AM
    hours[0][21] = 2 // Sunday 9 PM
    const out = html(h(HoursHeatmap, { hours }))
    expect(count(out, /heatCell isLevel/g)).toBe(7 * 24 + 5) // the grid plus the five steps of the scale
    expect(out).toContain('Mon 9 AM')
    expect(out).toContain('8 new conversations')
    expect(out).toContain('isLevel4') // the busiest slot
    expect(out).toContain('isLevel2') // 2 of 8 = a quarter
    expect(count(out, /<tbody>[\s\S]*<\/tbody>/g)).toBe(1)
    expect(count(out, /<tr>/g)).toBe(1 + 2)
  })

  test('an empty range says so instead of drawing a hot spot', () => {
    const out = html(h(HoursHeatmap, { hours: empty() }))
    expect(out).toContain('No conversations started in this range.')
    expect(out).not.toContain('Busiest:')
    expect(out).not.toContain('NaN')
  })
})

describe('ChannelMix', () => {
  test('a donut and a legend with the name, number and share of every channel', () => {
    const channels = [
      { key: 'Website', label: 'Website', conversations: 30 },
      { key: 'WhatsApp', label: 'WhatsApp', conversations: 10 },
    ]
    const out = html(h(ChannelMix, { channels }))
    expect(out).toContain('isSlot1')
    expect(out).toContain('isSlot3')
    expect(count(out, /<circle/g)).toBe(2) // one ring segment per channel
    expect(out).not.toContain('NaN')
    expect(out).toContain('75%')
    expect(out).toContain('25%')
    expect(out).toContain('40 conversations in this range')
    expect(out).toContain('Conversations by channel: Website 30 (75%), WhatsApp 10 (25%).')
  })

  test('says so when there are no channels', () => {
    expect(html(h(ChannelMix, { channels: [] }))).toContain('No channels yet.')
  })
})

describe('Sparkline', () => {
  test('draws a line and an end dot for two or more values, nothing for fewer', () => {
    const out = html(h(Sparkline, { values: [1, 4, null, 2] }))
    expect(out).toContain('<polyline')
    expect(out).toContain('<circle')
    expect(out).not.toContain('NaN')
    expect(html(h(Sparkline, { values: [3] }))).toBe('')
    expect(html(h(Sparkline, { values: [null, null, null] }))).toBe('')
  })
})

describe('VolumeBars', () => {
  test('one pair of bars per day scaled to the axis, a legend and a table view', () => {
    const days = [day(1, 2, 1), day(2, 8, 4), day(3, 0, 0)]
    const out = html(h(VolumeBars, { days, ariaLabel: 'New and resolved' }))
    expect(out).not.toContain('NaN')
    expect(count(out, /vbar isSeries1/g)).toBe(3)
    expect(count(out, /vbar isSeries2/g)).toBe(3)
    expect(out).toContain('height:100%') // 8 is the axis top (8)
    expect(out).toContain('height:50%') // 4 of 8
    expect(out).toContain('New conversations')
    expect(count(out, /<tr>/g)).toBe(1 + days.length)
  })

  test('a range with no conversations draws empty bars without errors', () => {
    expect(html(h(VolumeBars, { days: [day(1, 0, 0), day(2, 0, 0)], ariaLabel: 'x' }))).not.toContain('NaN')
  })
})

describe('PeriodCards', () => {
  test('four parts of the day with counts and shares, the busiest one marked', () => {
    const hours = Array.from({ length: 7 }, () => Array(24).fill(0))
    hours[1][10] = 3
    hours[2][19] = 1
    const out = html(h(PeriodCards, { hours }))
    expect(count(out, /periodCard/g)).toBe(4 + 1) // four cards, one with isBusiest
    expect(out).toContain('Morning')
    expect(out).toContain('6 AM – 12 PM')
    expect(out).toContain('Evening')
    expect(out).toContain('12 AM – 6 AM') // night: the end of the day wraps to 12 AM
    expect(out).toContain('3 new conversations')
    expect(out).toContain('75%')
    expect(count(out, /\bBusiest/g)).toBe(1) // the label only, not the isBusiest class
  })
})

describe('TrendChart over the hours of a day', () => {
  test('names each point with labelOf, in the axis, tooltip table and aria sentence', () => {
    const series = [{ key: 'median', label: 'Median first reply', short: '', className: 'isSeries7' }]
    const days = Array.from({ length: 24 }, (_, hour) => ({ date: String(hour), median: hour === 9 ? 2 : null }))
    const out = html(h(TrendChart, { days, series, ariaKey: 'reports.hourTrendAria', ariaLabel: 'By hour', labelOf: (point) => 'h' + point.date }))
    expect(out).not.toContain('NaN')
    expect(out).toContain('By hour, 24 hours')
    expect(out).toContain('h9')
    expect(count(out, /<tr>/g)).toBe(1 + 24)
  })
})
