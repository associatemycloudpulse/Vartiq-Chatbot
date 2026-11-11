// Tests for the campaign report CSV builder. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { toCsv } from './reportCsv'

describe('toCsv', () => {
  test('writes a header and rows with CRLF line endings, leaving empty values blank', () => {
    expect(toCsv(['Name', 'Sent', 'Open rate'], [['Spring', 10, null]])).toBe('Name,Sent,Open rate\r\nSpring,10,')
  })

  test('quotes commas, quotes and line breaks', () => {
    expect(toCsv(['Name'], [['Sale, "big"\nnow']])).toBe('Name\r\n"Sale, ""big""\nnow"')
  })

  test('stops a spreadsheet formula from running, but keeps negative numbers', () => {
    expect(toCsv(['x'], [['=SUM(A1)'], ['@cmd'], [-5]])).toBe("x\r\n'=SUM(A1)\r\n'@cmd\r\n-5")
  })
})
