// Builds and downloads the CSV of a campaign report (what the Reports page shows: campaigns, or one campaign's ad sets).
// Imported by: pages/admin/campaigns/CampaignReports.jsx, pages/admin/campaigns/reportCsv.test.js.

/**
 * One CSV cell: quoted when it holds a comma, quote or line break (quotes doubled). A cell that starts with = + - or @ gets a
 * leading apostrophe so a spreadsheet never runs it as a formula.
 * Used in: this file (toCsv).
 */
const cell = (value) => {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (/^[=+\-@]/.test(text) && Number.isNaN(Number(text))) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * CSV text for `rows` (arrays of values) under the `header` titles, with Windows line endings so Excel opens it cleanly.
 * Used in: this file (downloadCsv) and pages/admin/campaigns/CampaignReports.jsx.
 */
export const toCsv = (header, rows) => [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')

/**
 * Saves CSV text as a file named `filename` (a byte-order mark first, so Excel reads the characters correctly).
 * Used in: pages/admin/campaigns/CampaignReports.jsx.
 */
export const downloadCsv = (filename, csv) => {
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
