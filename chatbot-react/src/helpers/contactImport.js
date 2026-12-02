// Reads an uploaded contacts file (.csv or .xlsx) into rows the server's bulk import accepts, and splits them into requests.
// Imported by: pages/admin/contacts/ContactImportModal.jsx, helpers/contactImport.test.js.

// Largest file taken, and most contacts in one upload. Used in: this file (readContactsFile).
export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_ROWS = 20000

// Rows per request and the most JSON bytes per request (the server rejects bodies over 100 kB). Used in: this file (chunkRows).
const CHUNK_ROWS = 200
const CHUNK_BYTES = 60 * 1024

// The contact fields a column can be mapped to, in the order the mapping dropdowns list them. Phone is the mobile number.
// Used in: this file (autoMap), pages/admin/contacts/ContactImportModal.jsx.
export const IMPORT_FIELDS = ['name', 'email', 'phone', 'notes']

// Column titles accepted for each field (lower-case, letters only: spaces, "*" and punctuation are dropped). The template's own
// titles come first. Used in: this file (fieldOf).
const COLUMN_ALIASES = {
  name: ['name', 'fullname', 'contactname', 'customername', 'clientname'],
  email: ['email', 'emailaddress', 'mail', 'emailid', 'emailaddr'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'contactnumber', 'whatsapp', 'tel', 'telephone', 'cell'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks', 'remark'],
}

// Fields that must be in the file's header row. Used in: this file (rowsFromTable) and ContactImportModal.jsx.
export const REQUIRED_FIELDS = ['name', 'email', 'phone']

/**
 * Which field a column title means ('Email Address *' -> 'email'), or null for a column we do not use.
 * Used in: this file (rowsFromTable).
 */
const fieldOf = (title) => {
  const key = String(title ?? '').toLowerCase().replace(/[^a-z]/g, '')
  return Object.keys(COLUMN_ALIASES).find((field) => COLUMN_ALIASES[field].includes(key)) ?? null
}

/**
 * Parses CSV text (quoted cells, "" escapes, commas / semicolons / tabs as separators, any line ending) into rows of text.
 * Used in: this file (readContactsFile).
 */
export const parseCsv = (text) => {
  const source = text.replace(/^﻿/, '')
  const firstLine = source.split(/\r?\n/, 1)[0]
  const separator = [',', ';', '\t'].map((sep) => [sep, firstLine.split(sep).length]).sort((a, b) => b[1] - a[1])[0][0]
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === separator) {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows
}

/**
 * Guesses the field of every column of the header row: one entry per column, the field name or '' (skip). A field is given to the
 * first column that means it, so no two columns are mapped to the same field; later look-alikes stay unmapped.
 * Used in: this file (rowsFromTable), pages/admin/contacts/ContactImportModal.jsx.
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
 * Maps column `index` to `field` ('' = skip this column). A field already used by another column is refused (the mapping is returned
 * unchanged), so two columns can never fill one field. Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const assignField = (mapping, index, field) => {
  if (field && mapping.some((used, at) => at !== index && used === field)) return mapping
  return mapping.map((used, at) => (at === index ? field : used))
}

/**
 * Turns a table (first row = titles) into { rows, missing }: one { _row, name, email, phone, ... } object per non-empty line, and
 * the required fields no column is mapped to. `mapping` is one field per column ('' = skip); it defaults to the auto-detected one.
 * Used in: this file (readContactsFile), pages/admin/contacts/ContactImportModal.jsx.
 */
export const rowsFromTable = (table, mapping) => {
  const [titles = [], ...lines] = table
  const fields = mapping ?? autoMap(titles)
  const missing = REQUIRED_FIELDS.filter((field) => !fields.includes(field))
  const rows = lines
    .map((line, index) => {
      // `_row` is the spreadsheet line (the header is line 1), so the server can name the lines it rejects.
      const row = { _row: index + 2 }
      fields.forEach((field, index) => {
        const value = line[index]
        if (field && value !== null && value !== undefined && String(value).trim() !== '' && row[field] === undefined) row[field] = String(value).trim()
      })
      return row
    })
    .filter((row) => Object.keys(row).length > 1)
  return { rows, missing }
}

/**
 * Reads a .csv / .xlsx File. Resolves with { table, rows, missing }: the raw table (first row = titles, so the mapping step can
 * show it) and the rows / missing fields under the auto-detected mapping (see rowsFromTable); throws an Error whose message is a
 * translation key: 'contactImport.badType', 'contactImport.tooBig', 'contactImport.tooManyRows' or 'contactImport.unreadable'.
 * Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const readContactsFile = async (file) => {
  const name = file.name.toLowerCase()
  const isCsv = name.endsWith('.csv') || name.endsWith('.txt')
  if (!isCsv && !name.endsWith('.xlsx')) throw new Error('contactImport.badType')
  if (file.size > MAX_FILE_BYTES) throw new Error('contactImport.tooBig')
  let table
  try {
    if (isCsv) table = parseCsv(await file.text())
    else {
      // Loaded on demand: the Excel reader is only needed by people who upload an .xlsx.
      const { readSheet } = await import('read-excel-file/universal')
      table = await readSheet(file)
    }
  } catch {
    throw new Error('contactImport.unreadable')
  }
  const result = rowsFromTable(table)
  if (result.rows.length > MAX_ROWS) throw new Error('contactImport.tooManyRows')
  return { table, ...result }
}

/**
 * Splits rows into requests of at most CHUNK_ROWS rows and CHUNK_BYTES of JSON.
 * Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const chunkRows = (rows) => {
  const chunks = []
  let current = []
  let bytes = 0
  rows.forEach((row) => {
    const size = JSON.stringify(row).length + 1
    if (current.length && (current.length >= CHUNK_ROWS || bytes + size > CHUNK_BYTES)) {
      chunks.push(current)
      current = []
      bytes = 0
    }
    current.push(row)
    bytes += size
  })
  if (current.length) chunks.push(current)
  return chunks
}

/**
 * Joins the file's rows with what the server said about each (see POST contacts/import/check: { row, email, reason, existing }) into
 * the preview list, one entry per row: { row, name, email, phone, notes, status, reason, existing, source }. `status` is 'invalid'
 * (the server found a problem: `reason`), 'duplicate' (the email already appeared on an earlier good row of the file, as the
 * import itself decides) or 'valid'. `existing` marks a valid row whose email is already a contact (the import updates it).
 * `source` is the row to send to the import. Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const buildPreview = (rows, results) => {
  const checks = new Map(results.map((item) => [item.row, item]))
  const seen = new Set()
  return rows.map((row) => {
    const check = checks.get(row._row) ?? { reason: null, existing: false, email: String(row.email ?? '').toLowerCase() }
    let status = 'valid'
    let reason = check.reason
    if (reason) status = 'invalid'
    else if (seen.has(check.email)) {
      status = 'duplicate'
      reason = 'duplicate_in_file'
    } else seen.add(check.email)
    return {
      row: row._row,
      name: row.name ?? '',
      email: row.email ?? '',
      phone: row.phone ?? '',
      notes: row.notes ?? '',
      status,
      reason,
      existing: status === 'valid' && Boolean(check.existing),
      source: row,
    }
  })
}

/**
 * The numbers on the preview cards: { total, valid, invalid, duplicate, existing }. `existing` is part of `valid`.
 * Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const previewCounts = (entries) => ({
  total: entries.length,
  valid: entries.filter((entry) => entry.status === 'valid').length,
  invalid: entries.filter((entry) => entry.status === 'invalid').length,
  duplicate: entries.filter((entry) => entry.status === 'duplicate').length,
  existing: entries.filter((entry) => entry.existing).length,
})

// Which entries each preview filter keeps. Used in: this file (filterPreview), pages/admin/contacts/ContactImportModal.jsx.
export const PREVIEW_FILTERS = ['all', 'valid', 'invalid', 'duplicate', 'existing']

/**
 * The entries one filter ('all' | 'valid' | 'invalid' | 'duplicate' | 'existing') keeps.
 * Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const filterPreview = (entries, filter) => {
  if (filter === 'existing') return entries.filter((entry) => entry.existing)
  if (filter === 'all') return entries
  return entries.filter((entry) => entry.status === filter)
}

// A cell as CSV text: quoted when it holds a comma, quote or line break. A cell a spreadsheet would run as a formula ("=SUM(...)",
// "@x", "-cmd") gets a leading apostrophe; a phone number such as "+91 98765" is left as it is. Used in: this file (invalidCsv).
const csvCell = (value) => {
  let text = String(value ?? '')
  if (/^[=@\t\r]/.test(text) || /^[+-]\s*[A-Za-z(=]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * CSV text of the rows that will not be imported (invalid and duplicate entries): the spreadsheet row, the mapped fields and why it
 * was refused. `reasonText(reason)` gives the readable reason. Starts with a BOM so Excel reads accents correctly.
 * Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const invalidCsv = (entries, reasonText) => {
  const refused = entries.filter((entry) => entry.status !== 'valid')
  const lines = [['row', 'name', 'email', 'phone', 'notes', 'reason'], ...refused.map((entry) => [entry.row, entry.name, entry.email, entry.phone, entry.notes, reasonText(entry.reason)])]
  return `﻿${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/**
 * Saves `text` as a file named `fileName` through the browser's download. Used in: pages/admin/contacts/ContactImportModal.jsx.
 */
export const downloadCsv = (fileName, text) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
