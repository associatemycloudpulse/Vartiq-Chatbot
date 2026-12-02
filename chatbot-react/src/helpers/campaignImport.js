// Reads an uploaded campaigns file (.csv or .xlsx, one row per ad set) into rows the server's bulk campaign import accepts, groups them
// by campaign_key for the preview, and splits them into requests. There is no audience column: an imported ad set gets the default audience.
// The CSV reader, the mapping rule and the download are shared with the contact import (helpers/contactImport.js).
// Imported by: pages/admin/campaigns/CampaignImportModal.jsx, helpers/campaignImport.test.js.
import { parseCsv } from 'helpers/contactImport'

// Largest file taken (1 MB), and most rows in one upload. Used in: this file (readCampaignsFile).
export const MAX_FILE_BYTES = 1024 * 1024
export const MAX_ROWS = 2000

// Most ad sets one campaign holds (the server's constant.campaign.maxAdSetsPerCampaign). Used in: this file (buildPreview).
export const MAX_AD_SETS_PER_CAMPAIGN = 20

// Rows and campaigns per request, and the most JSON bytes per request (the server rejects bodies over 100 kB).
// Used in: this file (chunkGroups).
const CHUNK_ROWS = 200
const CHUNK_CAMPAIGNS = 50
const CHUNK_BYTES = 60 * 1024

// The columns of the template, in order. Used in: this file (autoMap), pages/admin/campaigns/CampaignImportModal.jsx.
export const IMPORT_FIELDS = ['campaign_key', 'campaign_name', 'objective', 'ad_set_name', 'email_subject', 'message', 'schedule']

// Fields that must be in the file's header row; the schedule is optional. Used in: this file (rowsFromTable) and CampaignImportModal.jsx.
export const REQUIRED_FIELDS = IMPORT_FIELDS.filter((field) => field !== 'schedule')

// The campaign objectives (the server's constant.campaign.objective). Used in: this file (normalizeObjective).
const OBJECTIVES = ['awareness', 'promotion', 'announcement', 'follow-up']

// Column titles accepted for each field (lower-case, letters only: spaces, "_" and punctuation are dropped). The template's own titles
// come first. A column that matches nothing (an old audience_tags column, say) stays unmapped and is left out of the import.
// Used in: this file (fieldOf).
const COLUMN_ALIASES = {
  campaign_key: ['campaignkey', 'key', 'campaignid', 'campaigncode', 'groupkey'],
  campaign_name: ['campaignname', 'campaign'],
  objective: ['objective', 'goal', 'campaignobjective'],
  ad_set_name: ['adsetname', 'adset', 'adsettitle'],
  email_subject: ['emailsubject', 'subject', 'subjectline'],
  message: ['message', 'body', 'emailbody', 'emailmessage', 'content'],
  schedule: ['schedule', 'scheduledat', 'scheduleat', 'scheduletime', 'scheduledatetime', 'sendat', 'senddate'],
}

/**
 * Which field a column title means ('Campaign Key *' -> 'campaign_key'), or null for a column we do not use.
 * Used in: this file (autoMap).
 */
const fieldOf = (title) => {
  const key = String(title ?? '').toLowerCase().replace(/[^a-z]/g, '')
  return IMPORT_FIELDS.find((field) => COLUMN_ALIASES[field].includes(key)) ?? null
}

/**
 * Guesses the field of every column of the header row: one entry per column, the field name or '' (skip). A field is given to the
 * first column that means it, so no two columns are mapped to the same field; later look-alikes stay unmapped.
 * Used in: this file (rowsFromTable), pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const autoMap = (titles = []) => {
  const taken = new Set()
  return titles.map((title) => {
    const field = fieldOf(title)
    if (!field || taken.has(field)) return ''
    taken.add(field)
    return field
  })
}

/**
 * The objective a cell means ('Follow up' -> 'follow-up'), or null. The server applies the same rule.
 * Used in: this file (buildPreview).
 */
export const normalizeObjective = (value) => {
  const key = String(value ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-')
  const objective = key === 'followup' ? 'follow-up' : key
  return OBJECTIVES.includes(objective) ? objective : null
}

const pad = (number) => String(number).padStart(2, '0')

/**
 * A spreadsheet cell as text. An Excel date cell arrives as a Date holding the cell's own clock time (in UTC), and is written back as
 * "YYYY-MM-DD HH:mm", the format of the schedule column.
 * Used in: this file (rowsFromTable).
 */
const cellText = (value) =>
  value instanceof Date
    ? `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}`
    : String(value).trim()

/**
 * A "YYYY-MM-DD HH:mm" (or "...THH:mm") schedule as a millisecond timestamp in the admin's own time zone, as the New Ad Set form does for
 * its date picker; null when it is not a real date and time. The server checks the same text again.
 * Used in: this file (rowsFromTable).
 */
export const scheduleTimestamp = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(value ?? '').trim())
  if (!match) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const date = new Date(year, month - 1, day, hour, minute)
  const real = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour
  return real && minute <= 59 ? date.getTime() : null
}

/**
 * Turns a table (first row = titles) into { rows, missing }: one { _row, campaign_key, ..., schedule, scheduledAt } object per non-empty
 * line, and the required fields no column is mapped to. `mapping` is one field per column ('' = skip); it defaults to the auto-detected one.
 * Used in: this file (readCampaignsFile), pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const rowsFromTable = (table, mapping) => {
  const [titles = [], ...lines] = table
  const fields = mapping ?? autoMap(titles)
  const missing = REQUIRED_FIELDS.filter((field) => !fields.includes(field))
  const rows = lines
    .map((line, index) => {
      // `_row` is the spreadsheet line (the header is line 1), so the server can name the lines it rejects.
      const row = { _row: index + 2 }
      fields.forEach((field, column) => {
        const value = line[column]
        // Only the seven template columns are ever read: nothing else a file or a mapping names reaches the rows.
        if (IMPORT_FIELDS.includes(field) && value !== null && value !== undefined && cellText(value) !== '' && row[field] === undefined) row[field] = cellText(value)
      })
      if (row.schedule !== undefined) row.scheduledAt = scheduleTimestamp(row.schedule)
      return row
    })
    .filter((row) => Object.keys(row).some((key) => IMPORT_FIELDS.includes(key)))
  return { rows, missing }
}

/**
 * Reads a .csv / .xlsx File. Resolves with { table, rows, missing }: the raw table (first row = titles, so the mapping step can show it) and
 * the rows / missing fields under the auto-detected mapping (see rowsFromTable); throws an Error whose message is a translation key:
 * 'campaignImport.badType', 'campaignImport.tooBig' (over 1 MB), 'campaignImport.tooManyRows' or 'campaignImport.unreadable'.
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const readCampaignsFile = async (file) => {
  const name = file.name.toLowerCase()
  const isCsv = name.endsWith('.csv')
  if (!isCsv && !name.endsWith('.xlsx')) throw new Error('campaignImport.badType')
  if (file.size > MAX_FILE_BYTES) throw new Error('campaignImport.tooBig')
  let table
  try {
    if (isCsv) table = parseCsv(await file.text())
    else {
      // Loaded on demand: the Excel reader is only needed by people who upload an .xlsx.
      const { readSheet } = await import('read-excel-file/universal')
      table = await readSheet(file)
    }
  } catch {
    throw new Error('campaignImport.unreadable')
  }
  const result = rowsFromTable(table)
  if (result.rows.length > MAX_ROWS) throw new Error('campaignImport.tooManyRows')
  return { table, ...result }
}

/**
 * Joins the file's rows with what the server said about each (POST campaigns/import/check: { row, reason, existing }) into the preview
 * list, one entry per row: { row, campaign, key, objective, adSet, subject, schedule, status, reason, existing, source }. `status` is
 * 'valid' or 'invalid' (`reason`). Rows that pass the server's check are then grouped by campaign_key (not case-sensitive), as the import
 * does: the first good row names the campaign (campaign_name and objective), a later row that says something else is
 * 'campaign_conflict', and rows beyond a campaign's 20 ad sets are 'adset_limit_reached'. `existing` marks a valid row whose campaign name is
 * already a campaign (the import still creates a new one). `source` is the row to send to the import.
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const buildPreview = (rows, results) => {
  const checks = new Map(results.map((item) => [item.row, item]))
  const groups = new Map()
  return rows.map((row) => {
    const check = checks.get(row._row) ?? { reason: null, existing: false }
    let reason = check.reason
    if (!reason) {
      const key = String(row.campaign_key ?? '').trim().toLowerCase()
      const campaign = String(row.campaign_name ?? '').trim()
      const objective = normalizeObjective(row.objective)
      const group = groups.get(key)
      if (!group) groups.set(key, { campaign, objective, count: 1 })
      else if (group.campaign !== campaign || group.objective !== objective) reason = 'campaign_conflict'
      else if (group.count >= MAX_AD_SETS_PER_CAMPAIGN) reason = 'adset_limit_reached'
      else group.count += 1
    }
    return {
      row: row._row,
      key: row.campaign_key ?? '',
      campaign: row.campaign_name ?? '',
      objective: row.objective ?? '',
      adSet: row.ad_set_name ?? '',
      subject: row.email_subject ?? '',
      schedule: row.schedule ?? '',
      status: reason ? 'invalid' : 'valid',
      reason,
      existing: !reason && Boolean(check.existing),
      source: row,
    }
  })
}

/**
 * The numbers on the preview cards: { total, valid, invalid, campaigns, existing }. `campaigns` counts the campaigns the valid rows
 * would create; `existing` is part of `valid`.
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const previewCounts = (entries) => {
  const valid = entries.filter((entry) => entry.status === 'valid')
  return {
    total: entries.length,
    valid: valid.length,
    invalid: entries.length - valid.length,
    campaigns: new Set(valid.map((entry) => entry.key.trim().toLowerCase())).size,
    existing: valid.filter((entry) => entry.existing).length,
  }
}

// Which entries each preview filter keeps. Used in: this file (filterPreview), pages/admin/campaigns/CampaignImportModal.jsx.
export const PREVIEW_FILTERS = ['all', 'valid', 'invalid', 'existing']

/**
 * The entries one filter ('all' | 'valid' | 'invalid' | 'existing') keeps.
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const filterPreview = (entries, filter) => {
  if (filter === 'existing') return entries.filter((entry) => entry.existing)
  if (filter === 'all') return entries
  return entries.filter((entry) => entry.status === filter)
}

/**
 * The valid rows grouped by campaign_key, in the order the campaigns first appear: [{ key, rows }], each `rows` in file order.
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx (import).
 */
export const groupValidRows = (entries) => {
  const groups = new Map()
  entries
    .filter((entry) => entry.status === 'valid')
    .forEach((entry) => {
      const key = entry.key.trim().toLowerCase()
      if (!groups.has(key)) groups.set(key, { key, rows: [] })
      groups.get(key).rows.push(entry.source)
    })
  return [...groups.values()]
}

/**
 * Splits campaign groups into requests of at most CHUNK_CAMPAIGNS campaigns, CHUNK_ROWS rows and CHUNK_BYTES of JSON. A group is never
 * split unless it is bigger than a request by itself (twenty long messages): then its rows go in parts, each part alone at the start of
 * its own request and marked `continued`, so the caller adds it to the campaign the first part created.
 * Returns [[{ key, rows, continued }]].
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx (import).
 */
export const chunkGroups = (groups) => {
  const requests = []
  let current = []
  let bytes = 0
  let rowCount = 0
  const flush = () => {
    if (current.length) requests.push(current)
    current = []
    bytes = 0
    rowCount = 0
  }
  const sizeOf = (rows) => rows.reduce((sum, row) => sum + JSON.stringify(row).length + 1, 0)

  groups.forEach((group) => {
    const parts = []
    let part = []
    let partBytes = 0
    group.rows.forEach((row) => {
      const size = JSON.stringify(row).length + 1
      if (part.length && partBytes + size > CHUNK_BYTES) {
        parts.push(part)
        part = []
        partBytes = 0
      }
      part.push(row)
      partBytes += size
    })
    parts.push(part)

    parts.forEach((rows, index) => {
      const size = sizeOf(rows)
      const full = current.length >= CHUNK_CAMPAIGNS || rowCount + rows.length > CHUNK_ROWS || bytes + size > CHUNK_BYTES
      if (index > 0 || (current.length && full)) flush()
      current.push({ key: group.key, rows, continued: index > 0 })
      bytes += size
      rowCount += rows.length
    })
  })
  flush()
  return requests
}

// A cell as CSV text: quoted when it holds a comma, quote or line break. A cell a spreadsheet would run as a formula ("=SUM(...)",
// "@x", "-cmd") gets a leading apostrophe. Used in: this file (invalidCsv).
const csvCell = (value) => {
  let text = String(value ?? '')
  if (/^[=@\t\r]/.test(text) || /^[+-]\s*[A-Za-z(=]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * CSV text of the rows that will not be imported: the spreadsheet row, the template columns and why it was refused. `reasonText(reason)`
 * gives the readable reason. Starts with a BOM so Excel reads accents correctly.
 * Used in: pages/admin/campaigns/CampaignImportModal.jsx.
 */
export const invalidCsv = (entries, reasonText) => {
  const refused = entries.filter((entry) => entry.status !== 'valid')
  const lines = [
    ['row', ...IMPORT_FIELDS, 'reason'],
    ...refused.map((entry) => [entry.row, ...IMPORT_FIELDS.map((field) => entry.source[field] ?? ''), reasonText(entry.reason)]),
  ]
  return `﻿${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}
