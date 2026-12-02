// HTTP handlers for Insights (Reports page); they call services/reportService.js.
// Imported by routes/report/reportRouter.js.
import { StatusCodes } from 'http-status-codes'
import { reportService } from '../services/reportService.js'
import sendResponse from '../utils/sendResponse.js'

/**
 * Report route handlers. Used in: routes/report/reportRouter.js.
 */
export const reportController = {
  /**
   * Returns the Insights numbers for the requested range (req.validated from the reportRange schema).
   * Used in: routes/report/reportRouter.js (GET /v1/reports/overview).
   */
  overview: async (req, res) => {
    const report = await reportService.overview(req.validated)
    sendResponse(res, StatusCodes.OK, report, req.__('common.fetched'))
  },

  /**
   * Sends the range's conversations as a CSV download (not the usual JSON shape).
   * Used in: routes/report/reportRouter.js (GET /v1/reports/export).
   */
  exportCsv: async (req, res) => {
    const { filename, csv } = await reportService.exportCsv(req.validated)
    res.status(StatusCodes.OK)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(csv)
  },
}
