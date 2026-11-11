// Insights (Reports page) API thunks. Results are kept in component state in pages/admin/reports/Reports.jsx.
// Imported by: pages/admin/reports/Reports.jsx.
import { createAsyncThunk } from '@reduxjs/toolkit'
import { pathObj } from 'services/apiPath'
import { getErrorMessage } from 'services/errorHandler'
import { apiDownload, apiGet } from 'services/httpServices'
import { createApiThunk } from './createApiThunk'

/**
 * Loads the Insights numbers for { from, to } (YYYY-MM-DD, inclusive) in the browser's time zone.
 * API: GET reports/overview (pathObj.REPORT_OVERVIEW).
 * Used in: pages/admin/reports/Reports.jsx (on mount and whenever the range changes).
 */
export const fetchInsights = createApiThunk('report/fetchInsights', ({ from, to }, { signal }) =>
  apiGet(pathObj.REPORT_OVERVIEW, { from, to, tzOffset: new Date().getTimezoneOffset() }, { signal }),
)

/**
 * Downloads the range as a CSV file and saves it through a temporary link. A failed download comes back as a
 * Blob, so its JSON error message is read from it for the toast.
 * API: GET reports/export (pathObj.REPORT_EXPORT).
 * Used in: pages/admin/reports/Reports.jsx ("Export CSV" button).
 */
export const downloadInsightsCsv = createAsyncThunk('report/downloadCsv', async ({ from, to }, { rejectWithValue }) => {
  try {
    const res = await apiDownload(pathObj.REPORT_EXPORT, { from, to, tzOffset: new Date().getTimezoneOffset() })
    const url = URL.createObjectURL(res.data)
    const link = document.createElement('a')
    link.href = url
    link.download = `insights-${from}-to-${to}.csv`
    link.click()
    // Give the browser a moment to start the download before the object URL is released.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch (err) {
    const body = err?.response?.data
    if (body instanceof Blob) {
      try {
        return rejectWithValue(JSON.parse(await body.text()).message)
      } catch {
        // Not JSON: fall through to the generic message.
      }
    }
    return rejectWithValue(getErrorMessage(err))
  }
})
