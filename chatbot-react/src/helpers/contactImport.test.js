// Tests for reading uploaded contact files. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { assignField, autoMap, buildPreview, chunkRows, filterPreview, invalidCsv, parseCsv, previewCounts, readContactsFile, rowsFromTable } from './contactImport'

describe('parseCsv', () => {
  test('handles quotes, commas inside cells, escaped quotes, a BOM and Windows line endings', () => {
    const table = parseCsv('﻿name *,email *,notes\r\n"Rao, Asha",a@x.io,"said ""hi"""\r\nBob,b@x.io,\r\n')
    expect(table).toEqual([
      ['name *', 'email *', 'notes'],
      ['Rao, Asha', 'a@x.io', 'said "hi"'],
      ['Bob', 'b@x.io', ''],
    ])
  })

  test('detects a semicolon separator', () => {
    expect(parseCsv('name;email\nA;a@x.io')[1]).toEqual(['A', 'a@x.io'])
  })
})

describe('rowsFromTable', () => {
  test('maps the template and common column names, numbers the lines and skips blank ones', () => {
    const { rows, missing } = rowsFromTable([
      ['Full Name', 'Email Address *', 'Mobile', 'Ignored'],
      ['A', 'a@x.io', 98765, 'zzz'],
      ['', '', '', ''],
      ['B', 'b@x.io'],
    ])
    expect(missing).toEqual([])
    expect(rows).toEqual([
      { _row: 2, name: 'A', email: 'a@x.io', phone: '98765' },
      { _row: 4, name: 'B', email: 'b@x.io' },
    ])
  })

  test('reports the required columns the file does not have', () => {
    expect(rowsFromTable([['name', 'phone'], ['A', '1']]).missing).toEqual(['email'])
    expect(rowsFromTable([['name', 'email'], ['A', 'a@x.io']]).missing).toEqual(['phone'])
  })
})

describe('column mapping', () => {
  test('autoMap detects every field, leaves unknown columns unmapped and never maps two columns to one field', () => {
    expect(autoMap(['Full Name', 'E-mail *', 'Mobile', 'Remarks', 'Company', 'Ignored'])).toEqual(['name', 'email', 'phone', 'notes', '', ''])
    expect(autoMap(['Email', 'Mail', 'Name'])).toEqual(['email', '', 'name'])
  })

  test('assignField changes a column, can skip it and refuses a field another column already has', () => {
    const mapping = ['name', 'email', '']
    expect(assignField(mapping, 2, 'phone')).toEqual(['name', 'email', 'phone'])
    expect(assignField(mapping, 1, '')).toEqual(['name', '', ''])
    expect(assignField(mapping, 2, 'email')).toBe(mapping)
  })

  test('rowsFromTable follows a manual mapping and reports a required field nothing is mapped to', () => {
    const table = [['Client', 'Contact'], ['Asha', 'a@x.io']]
    expect(rowsFromTable(table, ['name', 'email']).rows).toEqual([{ _row: 2, name: 'Asha', email: 'a@x.io' }])
    expect(rowsFromTable(table, ['name', '']).missing).toEqual(['email', 'phone'])
  })
})

describe('import preview', () => {
  const rows = [
    { _row: 2, name: 'A', email: 'a@x.io', phone: '1' },
    { _row: 3, name: 'B', email: 'bad', phone: '2' },
    { _row: 4, name: 'A again', email: 'a@x.io', phone: '3' },
    { _row: 5, name: 'C', email: 'c@x.io', phone: '4' },
    { _row: 6, name: 'No phone', email: 'n@x.io' },
  ]
  const results = [
    { row: 2, email: 'a@x.io', reason: null, existing: false },
    { row: 3, email: 'bad', reason: 'invalid_email', existing: false },
    { row: 4, email: 'a@x.io', reason: null, existing: false },
    { row: 5, email: 'c@x.io', reason: null, existing: true },
    { row: 6, email: 'n@x.io', reason: 'missing_phone', existing: false },
  ]

  test('marks invalid rows, a repeat of an earlier good email as a duplicate, and existing contacts', () => {
    const entries = buildPreview(rows, results)
    expect(entries.map((entry) => [entry.row, entry.status, entry.reason, entry.existing])).toEqual([
      [2, 'valid', null, false],
      [3, 'invalid', 'invalid_email', false],
      [4, 'duplicate', 'duplicate_in_file', false],
      [5, 'valid', null, true],
      [6, 'invalid', 'missing_phone', false],
    ])
    expect(previewCounts(entries)).toEqual({ total: 5, valid: 2, invalid: 2, duplicate: 1, existing: 1 })
  })

  test('an invalid first row does not make its later twin a duplicate, as the import decides', () => {
    const entries = buildPreview(
      [{ _row: 2, email: 'x@x.io' }, { _row: 3, email: 'x@x.io' }],
      [{ row: 2, email: 'x@x.io', reason: 'missing_name', existing: false }, { row: 3, email: 'x@x.io', reason: null, existing: false }],
    )
    expect(entries.map((entry) => entry.status)).toEqual(['invalid', 'valid'])
  })

  test('filters keep the right rows', () => {
    const entries = buildPreview(rows, results)
    expect(filterPreview(entries, 'all')).toHaveLength(5)
    expect(filterPreview(entries, 'valid').map((entry) => entry.row)).toEqual([2, 5])
    expect(filterPreview(entries, 'invalid').map((entry) => entry.row)).toEqual([3, 6])
    expect(filterPreview(entries, 'duplicate').map((entry) => entry.row)).toEqual([4])
    expect(filterPreview(entries, 'existing').map((entry) => entry.row)).toEqual([5])
  })

  test('the invalid-records CSV lists invalid and duplicate rows with a reason, quotes cells and defuses formulas', () => {
    const entries = buildPreview(
      [{ _row: 2, name: '=HYPERLINK("x")', email: 'bad', phone: '+91 98765', notes: 'a, b' }, { _row: 3, name: 'Ok', email: 'ok@x.io', phone: '1' }],
      [{ row: 2, email: 'bad', reason: 'invalid_email', existing: false }, { row: 3, email: 'ok@x.io', reason: null, existing: false }],
    )
    const csv = invalidCsv(entries, (reason) => `R:${reason}`)
    expect(csv).toBe('﻿row,name,email,phone,notes,reason\r\n2,"\'=HYPERLINK(""x"")",bad,+91 98765,"a, b",R:invalid_email\r\n')
  })
})

describe('chunkRows', () => {
  test('splits by row count', () => {
    const rows = Array.from({ length: 450 }, (_, i) => ({ _row: i + 2, name: 'n', email: `e${i}@x.io` }))
    expect(chunkRows(rows).map((chunk) => chunk.length)).toEqual([200, 200, 50])
  })

  test('splits by size so a request stays small', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ _row: i, name: 'n', email: 'e@x.io', notes: 'x'.repeat(20000) }))
    expect(chunkRows(rows).every((chunk) => chunk.length <= 3)).toBe(true)
  })
})

describe('readContactsFile', () => {
  test('reads a csv file and refuses other types', async () => {
    const csv = new File(['name,email\nA,a@x.io'], 'c.csv')
    expect((await readContactsFile(csv)).rows).toHaveLength(1)
    await expect(readContactsFile(new File(['x'], 'c.pdf'))).rejects.toThrow('contactImport.badType')
  })
})
