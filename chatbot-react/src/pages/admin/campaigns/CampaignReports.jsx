// Campaign reports page: how the campaigns performed. Top cards for all campaigns together (sent, delivery, opens, clicks,
// unsubscribes, failures), a table of campaigns, and, after a campaign is chosen, its ad sets and the most common reasons emails
// failed. "Export CSV" saves what is on screen. Numbers come from GET campaigns/report and POST campaigns/report/detail.
// Opens are counted by a tiny picture in the email, so mail programs that block or pre-load images make them approximate.
// Styled by ./campaignReports.css. Rendered at '/admin/campaigns/reports' inside AdminLayout.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Download, Megaphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import Loader from 'components/shared/Loader/Loader'
import { useLatestRequest } from 'helpers/asyncAction'
import { formatDateTime } from 'helpers/formatTime'
import { urls } from 'routes/url'
import { isAbortError } from 'services/errorHandler'
import { fetchCampaignReport, fetchCampaignReportDetail } from 'store/thunks/campaignThunk'
import { errorToast } from 'utils/toastMessage'
import { adSetStatus, objectiveLabel } from './campaignFormat'
import { downloadCsv, toCsv } from './reportCsv'
import './campaigns.css'
import './campaignReports.css'

/** A rate as "42.5%", or a dash when there is nothing to divide yet. Used in: this file (tables, cards). */
const rate = (value) => (value === null || value === undefined ? '—' : `${value}%`)

/**
 * Campaign reports page. Takes no props; the chosen campaign is the "?campaign=<id>" of the address.
 * Used in: routes/index.jsx
 */
export default function CampaignReports() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const campaignId = params.get('campaign')
  const [overview, setOverview] = useState(null)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState(false)
  // One request at a time per block: a newer one cancels the older, and leaving the page cancels both.
  const loadOverview = useLatestRequest()
  const loadDetail = useLatestRequest()

  const reload = useCallback(async () => {
    try {
      setOverview(await loadOverview(fetchCampaignReport()).unwrap())
      setError(false)
    } catch (message) {
      if (isAbortError(message)) return
      setError(true)
      errorToast(message)
    }
  }, [loadOverview])

  useEffect(() => {
    reload()
  }, [reload])

  // The chosen campaign's details; cleared when none is chosen.
  useEffect(() => {
    if (!campaignId) {
      setDetail(null)
      return
    }
    loadDetail(fetchCampaignReportDetail(campaignId))
      .unwrap()
      .then(setDetail)
      .catch((message) => {
        if (isAbortError(message)) return
        setDetail(null)
        errorToast(message)
      })
  }, [campaignId, loadDetail])

  // The detail on screen belongs to the chosen campaign only once it has arrived.
  const shownDetail = detail?.campaign.id === campaignId ? detail : null

  /**
   * Saves the table on screen as a CSV file: the campaigns, or the chosen campaign's ad sets.
   * Used in: this file ("Export CSV" button).
   */
  const onExport = () => {
    const columns = ['recipients', 'sent', 'failed', 'deliveryRate', 'opened', 'openRate', 'clicked', 'clickRate', 'unsubscribed', 'unsubscribeRate']
    const header = [t(shownDetail ? 'campaigns.reports.adSet' : 'campaigns.reports.campaign'), ...columns.map((column) => t(`campaigns.reports.columns.${column}`))]
    const rows = (shownDetail ? shownDetail.adSets : overview.campaigns).map((row) => [row.name, ...columns.map((column) => row[column])])
    downloadCsv(shownDetail ? `campaign-${shownDetail.campaign.name}.csv` : 'campaigns-report.csv', toCsv(header, rows))
  }

  if (!overview) {
    return (
      <div className="page">
        {error ? (
          <div className="empty-state">
            <strong>{t('campaigns.reports.loadFailed')}</strong>
            <button type="button" className="btn btn-primary" onClick={reload}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : (
          <div className="lazy-loader">
            <Loader label={t('campaigns.reports.loading')} />
          </div>
        )}
      </div>
    )
  }

  const { totals, campaigns } = overview
  const cards = [
    { id: 'sent', value: totals.sent, hint: t('campaigns.reports.ofRecipients', { count: totals.recipients }) },
    { id: 'deliveryRate', value: rate(totals.deliveryRate), hint: t('campaigns.reports.failedCount', { count: totals.failed }) },
    { id: 'openRate', value: rate(totals.openRate), hint: t('campaigns.reports.peopleCount', { count: totals.opened }) },
    { id: 'clickRate', value: rate(totals.clickRate), hint: t('campaigns.reports.peopleCount', { count: totals.clicked }) },
    { id: 'unsubscribed', value: totals.unsubscribed, hint: rate(totals.unsubscribeRate) },
  ]

  /** The metric cells of one table row (campaign or ad set). Used in: this file (both tables). */
  const metricCells = (row) => (
    <>
      <td className="is-number">{row.sent}</td>
      <td className="is-number">{rate(row.deliveryRate)}</td>
      <td className="is-number">
        {rate(row.openRate)} <span className="muted">({row.opened})</span>
      </td>
      <td className="is-number">
        {rate(row.clickRate)} <span className="muted">({row.clicked})</span>
      </td>
      <td className="is-number">{row.unsubscribed}</td>
      <td className={row.failed > 0 ? 'is-number is-warn' : 'is-number'}>{row.failed}</td>
    </>
  )
  const headCells = ['sent', 'deliveryRate', 'openRate', 'clickRate', 'unsubscribed', 'failed'].map((column) => (
    <th key={column} scope="col" className="is-number">
      {t(`campaigns.reports.columns.${column}`)}
    </th>
  ))

  return (
    <div className="page report-page">
      <Link to={shownDetail || campaignId ? urls.campaignReports : urls.campaigns} className="campaign-back">
        <ArrowLeft size={16} /> {shownDetail || campaignId ? t('campaigns.reports.allCampaigns') : t('campaigns.detail.all')}
      </Link>

      <div className="page-header">
        <div>
          <h1>{shownDetail ? shownDetail.campaign.name : t('campaigns.reports.title')}</h1>
          <p>
            {shownDetail ? (
              <span className="badge badge-blue">{objectiveLabel(shownDetail.campaign.objective)}</span>
            ) : (
              t('campaigns.reports.subtitle')
            )}
          </p>
        </div>
        <button type="button" className="btn btn-outline" onClick={onExport} disabled={campaignId ? !shownDetail : campaigns.length === 0}>
          <Download size={16} aria-hidden="true" /> {t('campaigns.reports.export')}
        </button>
      </div>

      {/* Section: the numbers of the chosen campaign, else of all campaigns together */}
      <div className="report-cards">
        {(shownDetail
          ? [
              { id: 'sent', value: shownDetail.totals.sent, hint: t('campaigns.reports.ofRecipients', { count: shownDetail.totals.recipients }) },
              { id: 'deliveryRate', value: rate(shownDetail.totals.deliveryRate), hint: t('campaigns.reports.failedCount', { count: shownDetail.totals.failed }) },
              { id: 'openRate', value: rate(shownDetail.totals.openRate), hint: t('campaigns.reports.peopleCount', { count: shownDetail.totals.opened }) },
              { id: 'clickRate', value: rate(shownDetail.totals.clickRate), hint: t('campaigns.reports.peopleCount', { count: shownDetail.totals.clicked }) },
              { id: 'unsubscribed', value: shownDetail.totals.unsubscribed, hint: rate(shownDetail.totals.unsubscribeRate) },
            ]
          : cards
        ).map((card) => (
          <div key={card.id} className="report-card">
            <span>{t(`campaigns.reports.columns.${card.id}`)}</span>
            <strong>{card.value}</strong>
            <small>{card.hint}</small>
          </div>
        ))}
      </div>

      {/* Section: campaigns, or the chosen campaign's ad sets */}
      <section className="report-box">
        {shownDetail ? (
          <>
            <div className="report-box-head">
              <h2>{t('campaigns.reports.adSets')}</h2>
            </div>
            <div className="report-table-box">
              <table className="report-table">
                <thead>
                  <tr>
                    <th scope="col">{t('campaigns.reports.adSet')}</th>
                    {headCells}
                  </tr>
                </thead>
                <tbody>
                  {shownDetail.adSets.length === 0 && (
                    <tr>
                      <td colSpan={7} className="muted">
                        {t('campaigns.reports.noAdSets')}
                      </td>
                    </tr>
                  )}
                  {shownDetail.adSets.map((row) => {
                    const status = adSetStatus({ status: row.status, stats: { sent: row.sent, failed: row.failed } })
                    return (
                      <tr key={row.id}>
                        <th scope="row">
                          <span className="report-name">
                            {row.name}
                            <span className={`badge ${status.badge}`}>{status.label}</span>
                          </span>
                          {row.startedAt && <small className="muted">{formatDateTime(row.startedAt)}</small>}
                        </th>
                        {metricCells(row)}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : campaigns.length === 0 ? (
          <div className="empty-state">
            <Megaphone />
            <strong>{t('campaigns.empty')}</strong>
          </div>
        ) : (
          <div className="report-table-box">
            <table className="report-table">
              <thead>
                <tr>
                  <th scope="col">{t('campaigns.reports.campaign')}</th>
                  {headCells}
                </tr>
              </thead>
              <tbody>
                {campaigns.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <Link to={`${urls.campaignReports}?campaign=${row.id}`} className="report-link">
                        {row.name}
                      </Link>
                      <small className="muted">
                        {objectiveLabel(row.objective)} · {t('campaigns.reports.adSetCount', { count: row.adSets })}
                        {row.lastSentAt ? ` · ${formatDateTime(row.lastSentAt)}` : ''}
                      </small>
                    </th>
                    {metricCells(row)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section: why emails failed (a chosen campaign only) */}
      {shownDetail && shownDetail.failureReasons.length > 0 && (
        <section className="report-box">
          <div className="report-box-head">
            <h2>{t('campaigns.reports.failureReasons')}</h2>
          </div>
          <ul className="report-reasons">
            {shownDetail.failureReasons.map((item) => (
              <li key={item.reason}>
                <span>{item.reason}</span>
                <strong>{item.count}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="muted text-sm report-note">{t('campaigns.reports.note')}</p>
    </div>
  )
}
