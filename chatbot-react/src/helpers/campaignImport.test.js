import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  IMPORT_FIELDS,
  MAX_FILE_BYTES,
  REQUIRED_FIELDS,
  autoMap,
  buildPreview,
  chunkGroups,
  filterPreview,
  groupValidRows,
  invalidCsv,
  normalizeObjective,
  previewCounts,
  readCampaignsFile,
  rowsFromTable,
  scheduleTimestamp,
} from './campaignImport'

const TEMPLATES = path.resolve(import.meta.dirname, '../../public/templates')
const HEADER = ['campaign_key', 'campaign_name', 'objective', 'ad_set_name', 'email_subject', 'message', 'schedule']
const line = (extra = {}) => ({ campaign_key: 'spring', campaign_name: 'Spring Sale', objective: 'promotion', ad_set_name: 'A', email_subject: 'Hi', message: 'Hello', ...extra })
const rowsOf = (...extras) => extras.map((extra, index) => ({ _row: index + 2, ...line(extra) }))
const csvFile = (text, name = 'campaigns.csv') => new File([text], name, { type: 'text/csv' })
const noServerProblems = (rows) => rows.map((row) => ({ row: row._row, reason: null, existing: false }))

describe('columns and mapping', () => {
  test('the upload takes exactly the seven template columns, and none is an audience column', () => {
    expect(IMPORT_FIELDS).toEqual(HEADER)
    expect(REQUIRED_FIELDS).toEqual(HEADER.slice(0, 6))
    expect(IMPORT_FIELDS.join(' ')).not.toMatch(/audience|tag|label/)
  })

  test('maps the template titles and leaves other columns, such as audience_tags, unmapped', () => {
    expect(autoMap(HEADER)).toEqual(HEADER)
    expect(autoMap(['Campaign Key *', 'Campaign Name', 'Goal', 'Ad Set', 'Subject', 'Body', 'Send at'])).toEqual(HEADER)
    expect(autoMap([...HEADER, 'audience_tags', 'Audience Tags', 'tags', 'labels'])).toEqual([...HEADER, '', '', '', ''])
  })

  test('one file column per template column', () => {
    expect(autoMap(['campaign_key', 'key', 'campaign_name'])).toEqual(['campaign_key', '', 'campaign_name'])
  })

  test('rows never carry anything but the template columns, even from a forced mapping', () => {
    const table = [[...HEADER, 'audience_tags'], ['k', 'N', 'promotion', 'A', 'S', 'M', '', 'vip, paid']]
    const { rows } = rowsFromTable(table, [...HEADER, 'audience_tags'])
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]).sort()).toEqual(['_row', 'ad_set_name', 'campaign_key', 'campaign_name', 'email_subject', 'message', 'objective'].sort())
    expect(JSON.stringify(rows)).not.toMatch(/vip|audience/)
  })

  test('reports the required columns no file column is mapped to; the schedule is optional', () => {
    const table = [['campaign_key', 'campaign_name', 'objective', 'ad_set_name', 'email_subject'], ['k', 'N', 'promotion', 'A', 'S']]
    expect(rowsFromTable(table).missing).toEqual(['message'])
    const complete = [HEADER.slice(0, 6), ['k', 'N', 'promotion', 'A', 'S', 'M']]
    expect(rowsFromTable(complete).missing).toEqual([])
  })

  test('numbers rows by spreadsheet line, trims cells and drops empty lines', () => {
    const table = [HEADER, [' k ', ' N ', 'promotion', 'A', 'S', 'M', ''], ['', '', '', '', '', '', ''], ['k2', 'N2', 'awareness', 'B', 'S', 'M', '']]
    const { rows } = rowsFromTable(table)
    expect(rows.map((row) => row._row)).toEqual([2, 4])
    expect(rows[0].campaign_key).toBe('k')
    expect(rows[0].campaign_name).toBe('N')
    expect(rows[0].schedule).toBeUndefined()
  })

  test('keeps the text of numbers and turns an Excel date cell into the schedule text', () => {
    const table = [HEADER, ['k', 'N', 'promotion', 'A', 'S', 12345, new Date(Date.UTC(2030, 0, 15, 9, 30))]]
    const [row] = rowsFromTable(table).rows
    expect(row.message).toBe('12345')
    expect(row.schedule).toBe('2030-01-15 09:30')
    expect(row.scheduledAt).toBe(new Date(2030, 0, 15, 9, 30).getTime())
  })
})

describe('schedule and objective', () => {
  test('reads a schedule as local time, or null when it is not a real date and time', () => {
    expect(scheduleTimestamp('2030-01-15 09:30')).toBe(new Date(2030, 0, 15, 9, 30).getTime())
    expect(scheduleTimestamp('2030-01-15T09:30')).toBe(new Date(2030, 0, 15, 9, 30).getTime())
    for (const bad of ['2030-02-31 10:00', '2030-01-15', '15/01/2030 09:30', '2030-01-15 24:00', '2030-01-15 09:60', 'soon', '', null, 46000.5]) {
      expect(scheduleTimestamp(bad), String(bad)).toBeNull()
    }
  })

  test('an unreadable schedule keeps its text and has no timestamp, so the server refuses the row', () => {
    const [row] = rowsFromTable([HEADER, ['k', 'N', 'promotion', 'A', 'S', 'M', 'next week']]).rows
    expect(row.schedule).toBe('next week')
    expect(row.scheduledAt).toBeNull()
  })

  test('reads the objective like the server does', () => {
    expect(normalizeObjective('Follow Up')).toBe('follow-up')
    expect(normalizeObjective('follow_up')).toBe('follow-up')
    expect(normalizeObjective('PROMOTION ')).toBe('promotion')
    expect(normalizeObjective('sales')).toBeNull()
  })
})

describe('reading a file', () => {
  test('reads the CSV template: seven columns, three ad sets, nothing missing', async () => {
    const text = fs.readFileSync(path.join(TEMPLATES, 'campaigns-template.csv'), 'utf8')
    const read = await readCampaignsFile(csvFile(text))
    expect(read.table[0]).toEqual(HEADER)
    expect(read.missing).toEqual([])
    expect(read.rows).toHaveLength(3)
    expect(read.rows.map((row) => row.campaign_key)).toEqual(['spring-sale', 'spring-sale', 'new-menu'])
    expect(read.rows[0].message).toContain('Our spring sale starts this weekend')
    expect(read.rows[0].schedule).toBeUndefined()
    expect(read.rows[1].schedule).toBe('2030-01-15 09:30')
    expect(read.rows[1].scheduledAt).toBe(new Date(2030, 0, 15, 9, 30).getTime())
  })

  test('reads the Excel template the same way', async () => {
    const bytes = fs.readFileSync(path.join(TEMPLATES, 'campaigns-template.xlsx'))
    const read = await readCampaignsFile(new File([bytes], 'campaigns-template.xlsx'))
    expect(read.table[0]).toEqual(HEADER)
    expect(read.missing).toEqual([])
    expect(read.rows).toHaveLength(3)
    expect(read.rows[1].schedule).toBe('2030-01-15 09:30')
    expect(read.rows[2].campaign_name).toBe('New Menu Launch')
  })

  test('the CSV and Excel templates hold the same rows', async () => {
    const csv = await readCampaignsFile(csvFile(fs.readFileSync(path.join(TEMPLATES, 'campaigns-template.csv'), 'utf8')))
    const xlsx = await readCampaignsFile(new File([fs.readFileSync(path.join(TEMPLATES, 'campaigns-template.xlsx'))], 'x.xlsx'))
    const clean = (rows) => rows.map(({ scheduledAt: _scheduledAt, message, ...rest }) => ({ ...rest, message: message.replace(/\r/g, '') }))
    expect(clean(xlsx.rows)).toEqual(clean(csv.rows))
  })

  test('only .xlsx and .csv are accepted', async () => {
    for (const name of ['campaigns.xls', 'campaigns.txt', 'campaigns.pdf', 'campaigns.xlsm', 'campaigns']) {
      await expect(readCampaignsFile(new File(['a,b'], name)), name).rejects.toThrow('campaignImport.badType')
    }
  })

  test('refuses a file over 1 MB and takes one of exactly 1 MB', async () => {
    expect(MAX_FILE_BYTES).toBe(1024 * 1024)
    const head = `${HEADER.join(',')}\nk,N,promotion,A,S,`
    const padded = (size) => `${head}${'x'.repeat(size - head.length)}\n`
    const exact = padded(MAX_FILE_BYTES - 1)
    expect(new TextEncoder().encode(exact).length).toBe(MAX_FILE_BYTES)
    await expect(readCampaignsFile(csvFile(exact))).resolves.toMatchObject({ missing: [] })
    const over = `${exact} `
    await expect(readCampaignsFile(csvFile(over))).rejects.toThrow('campaignImport.tooBig')
    await expect(readCampaignsFile(new File([new Uint8Array(5 * 1024 * 1024)], 'big.xlsx'))).rejects.toThrow('campaignImport.tooBig')
  })

  test('refuses an unreadable Excel file and a file with too many rows', async () => {
    await expect(readCampaignsFile(new File(['not a zip file'], 'broken.xlsx'))).rejects.toThrow('campaignImport.unreadable')
    const many = `${HEADER.join(',')}\n${Array.from({ length: 2001 }, (_, index) => `k${index},N,promotion,A,S,M,`).join('\n')}`
    await expect(readCampaignsFile(csvFile(many))).rejects.toThrow('campaignImport.tooManyRows')
  })
})

describe('preview', () => {
  test('groups rows by campaign_key (any capitals) and counts campaigns', () => {
    const rows = rowsOf({}, { campaign_key: 'SPRING', ad_set_name: 'B' }, { campaign_key: 'autumn', campaign_name: 'Autumn' })
    const preview = buildPreview(rows, noServerProblems(rows))
    expect(preview.map((entry) => entry.status)).toEqual(['valid', 'valid', 'valid'])
    expect(previewCounts(preview)).toEqual({ total: 3, valid: 3, invalid: 0, campaigns: 2, existing: 0 })
  })

  test('keeps the server verdict of a row and leaves it out of its group', () => {
    const rows = rowsOf({}, { ad_set_name: '' }, { ad_set_name: 'C' })
    const results = [{ row: 2, reason: null, existing: false }, { row: 3, reason: 'missing_ad_set_name', existing: false }, { row: 4, reason: null, existing: false }]
    const preview = buildPreview(rows, results)
    expect(preview.map((entry) => [entry.status, entry.reason])).toEqual([['valid', null], ['invalid', 'missing_ad_set_name'], ['valid', null]])
    expect(previewCounts(preview)).toMatchObject({ valid: 2, invalid: 1, campaigns: 1 })
  })

  test('a row that disagrees with the first row of its campaign_key is a conflict', () => {
    const rows = rowsOf({}, { campaign_name: 'Spring Sale 2' }, { objective: 'Awareness' }, { objective: 'PROMOTION', ad_set_name: 'ok' })
    const preview = buildPreview(rows, noServerProblems(rows))
    expect(preview.map((entry) => entry.reason)).toEqual([null, 'campaign_conflict', 'campaign_conflict', null])
  })

  test('a campaign holds at most 20 ad sets', () => {
    const rows = rowsOf(...Array.from({ length: 22 }, (_, index) => ({ ad_set_name: `Set ${index}` })))
    const preview = buildPreview(rows, noServerProblems(rows))
    expect(preview.filter((entry) => entry.status === 'valid')).toHaveLength(20)
    expect(preview.slice(20).map((entry) => entry.reason)).toEqual(['adset_limit_reached', 'adset_limit_reached'])
  })

  test('flags an existing campaign name and filters the rows', () => {
    const rows = rowsOf({}, { campaign_key: 'b', campaign_name: 'Old' }, { ad_set_name: '' })
    const preview = buildPreview(rows, [{ row: 2, reason: null, existing: false }, { row: 3, reason: null, existing: true }, { row: 4, reason: 'missing_ad_set_name', existing: false }])
    expect(previewCounts(preview)).toMatchObject({ total: 3, valid: 2, invalid: 1, existing: 1 })
    expect(filterPreview(preview, 'existing').map((entry) => entry.row)).toEqual([3])
    expect(filterPreview(preview, 'invalid').map((entry) => entry.row)).toEqual([4])
    expect(filterPreview(preview, 'valid').map((entry) => entry.row)).toEqual([2, 3])
    expect(filterPreview(preview, 'all')).toHaveLength(3)
  })

  test('a preview entry carries no audience data', () => {
    const rows = [{ ...rowsOf({})[0], audience_tags: 'vip' }]
    const [entry] = buildPreview(rows, noServerProblems(rows))
    expect(Object.keys(entry).join(' ')).not.toMatch(/audience|tag|label/)
  })

  test('the invalid rows download holds the template columns and the reason, and defuses formulas', () => {
    const rows = rowsOf({}, { ad_set_name: '', email_subject: '=HYPERLINK("http://x")' })
    const preview = buildPreview(rows, [{ row: 2, reason: null, existing: false }, { row: 3, reason: 'missing_ad_set_name', existing: false }])
    const csv = invalidCsv(preview, (reason) => `reason:${reason}`)
    const lines = csv.replace('﻿', '').trim().split('\r\n')
    expect(lines[0]).toBe(`row,${HEADER.join(',')},reason`)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain("'=HYPERLINK")
    expect(lines[1].endsWith('reason:missing_ad_set_name')).toBe(true)
  })
})

describe('requests', () => {
  const entriesOf = (rows) => buildPreview(rows, noServerProblems(rows))

  test('groups the valid rows by campaign_key in the order they appear', () => {
    const rows = rowsOf({ campaign_key: 'b', campaign_name: 'B' }, { campaign_key: 'a', campaign_name: 'A' }, { campaign_key: 'B', campaign_name: 'B', ad_set_name: 'two' }, { objective: '' })
    const groups = groupValidRows(entriesOf(rows).map((entry) => (entry.row === 5 ? { ...entry, status: 'invalid' } : entry)))
    expect(groups.map((group) => [group.key, group.rows.map((row) => row._row)])).toEqual([['b', [2, 4]], ['a', [3]]])
  })

  test('small uploads go in one request; nothing is split', () => {
    const groups = groupValidRows(entriesOf(rowsOf({}, { ad_set_name: 'B' }, { campaign_key: 'x', campaign_name: 'X' })))
    const requests = chunkGroups(groups)
    expect(requests).toHaveLength(1)
    expect(requests[0].map((entry) => [entry.key, entry.rows.length, entry.continued])).toEqual([['spring', 2, false], ['x', 1, false]])
  })

  test('at most 50 campaigns and 200 rows per request', () => {
    const rows = Array.from({ length: 120 }, (_, index) => ({ _row: index + 2, ...line({ campaign_key: `k${index}`, campaign_name: `C${index}` }) }))
    const requests = chunkGroups(groupValidRows(entriesOf(rows)))
    expect(requests.map((request) => request.length)).toEqual([50, 50, 20])
    const wide = Array.from({ length: 450 }, (_, index) => ({ _row: index + 2, ...line({ campaign_key: `w${Math.floor(index / 15)}`, campaign_name: `W${Math.floor(index / 15)}`, ad_set_name: `s${index}` }) }))
    for (const request of chunkGroups(groupValidRows(entriesOf(wide)))) {
      expect(request.reduce((sum, entry) => sum + entry.rows.length, 0)).toBeLessThanOrEqual(200)
    }
  })

  test('keeps every request under the 100 kB body limit and every row exactly once', () => {
    const long = 'm'.repeat(5000)
    const rows = Array.from({ length: 60 }, (_, index) => ({ _row: index + 2, ...line({ campaign_key: `k${Math.floor(index / 20)}`, campaign_name: `C${Math.floor(index / 20)}`, ad_set_name: `s${index}`, message: long }) }))
    const requests = chunkGroups(groupValidRows(entriesOf(rows)))
    for (const request of requests) {
      expect(JSON.stringify({ fileSize: 1, campaigns: request.map(({ rows: part }) => ({ campaignId: '64b7f0c2a1b2c3d4e5f60718', rows: part })) }).length).toBeLessThan(100 * 1024)
    }
    expect(requests.flat().flatMap((entry) => entry.rows.map((row) => row._row)).sort((a, b) => a - b)).toEqual(rows.map((row) => row._row))
  })

  test('a campaign too big for one request is sent in parts that continue the first', () => {
    const long = 'm'.repeat(5000)
    const rows = Array.from({ length: 20 }, (_, index) => ({ _row: index + 2, ...line({ ad_set_name: `s${index}`, message: long }) }))
    const requests = chunkGroups(groupValidRows(entriesOf(rows)))
    expect(requests.length).toBeGreaterThan(1)
    const parts = requests.flat()
    expect(parts.every((entry) => entry.key === 'spring')).toBe(true)
    expect(parts.map((entry) => entry.continued)).toEqual(parts.map((_, index) => index > 0))
    // A continued part always starts its own request, after the request that made the campaign.
    requests.forEach((request, index) => {
      if (index > 0) expect(request[0].continued).toBe(true)
    })
    expect(parts.reduce((sum, entry) => sum + entry.rows.length, 0)).toBe(20)
  })
})
