// Small pure helpers of the admin dashboard: the Team table (filter by name, sort by a column) and the "vs yesterday" figure of a card.
// Imported by pages/admin/dashboard/Dashboard.jsx and pages/admin/dashboard/dashboardTable.test.js.

// Columns the Team table can be sorted by, with how each is read from a row. A null (no figure yet) always sorts last, whichever way.
// Used in: this file (sortRows) and pages/admin/dashboard/Dashboard.jsx (column headers).
export const SORT_COLUMNS = ['name', 'open', 'unattended', 'closedToday', 'avgReplySeconds', 'csat']

/**
 * Rows whose name contains the typed text (any letter case, extra spaces ignored); empty text keeps every row.
 * Used in: pages/admin/dashboard/Dashboard.jsx (Team table search box).
 */
export const filterRows = (rows, query) => {
  const text = String(query ?? '').trim().toLowerCase()
  return text ? rows.filter((row) => String(row.name ?? '').toLowerCase().includes(text)) : rows
}

/**
 * A sorted copy of `rows` by one column ('asc' | 'desc'). Names compare by locale; a row without a figure (null) is last in both
 * directions, so a dash never leads the table. The sort is stable: equal rows keep their order. `sort` null keeps the given order.
 * Used in: pages/admin/dashboard/Dashboard.jsx (Team table).
 */
export const sortRows = (rows, sort) => {
  if (!sort || !SORT_COLUMNS.includes(sort.key)) return rows
  const direction = sort.dir === 'desc' ? -1 : 1
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const left = a.row[sort.key]
      const right = b.row[sort.key]
      if (left == null && right == null) return a.index - b.index
      if (left == null) return 1
      if (right == null) return -1
      const order = typeof left === 'string' ? left.localeCompare(right) : left - right
      return order ? order * direction : a.index - b.index
    })
    .map(({ row }) => row)
}

/**
 * The sort after a click on a column header: a new column starts ascending (names) or descending (numbers, biggest first), the same
 * column flips, and a third click on a number column goes back to the given order (null).
 * Used in: pages/admin/dashboard/Dashboard.jsx (column header buttons).
 */
export const nextSort = (current, key) => {
  const firstDir = key === 'name' ? 'asc' : 'desc'
  if (current?.key !== key) return { key, dir: firstDir }
  if (current.dir === firstDir) return { key, dir: firstDir === 'asc' ? 'desc' : 'asc' }
  return key === 'name' ? { key, dir: 'asc' } : null
}

/**
 * How today compares with the same stretch of yesterday: { delta, direction: 'up' | 'down' | 'flat', percent }. `percent` is the
 * change in whole percent, or null when yesterday had none (a percent of zero means nothing). Returns null when either number is
 * missing, so an older server that sends no trend shows no line.
 * Used in: pages/admin/dashboard/Dashboard.jsx (KPI cards).
 */
export const trendOf = (today, yesterday) => {
  if (!Number.isFinite(today) || !Number.isFinite(yesterday)) return null
  const delta = today - yesterday
  return {
    delta,
    direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
    // Rounded away from zero on a half, so +37.5% and -37.5% read as 38% and -38%.
    percent: yesterday > 0 ? Math.sign(delta) * Math.round((Math.abs(delta) / yesterday) * 100) : null,
  }
}
