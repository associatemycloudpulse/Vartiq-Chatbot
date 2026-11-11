// Campaigns page: table of campaigns with their ad-set count and delivery numbers, a "New campaign" modal and a bulk upload modal.
// Styled by ./campaigns.css (+ shared table styles). Rendered at urls.campaigns ('/admin/campaigns') inside AdminLayout.
import { useCallback, useEffect, useState } from 'react'
import { ChartColumn, Megaphone, Plus, Trash2, Upload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { Link, useNavigate } from 'react-router-dom'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import Loader from 'components/shared/Loader/Loader'
import { useLatestRequest } from 'helpers/asyncAction'
import useAutoRefresh from 'helpers/autoRefresh'
import { relativeTime } from 'helpers/formatTime'
import { urls } from 'routes/url'
import { deleteCampaign, fetchCampaigns } from 'store/thunks/campaignThunk'
import { isAbortError } from 'services/errorHandler'
import { errorToast } from 'utils/toastMessage'
import CampaignFormModal from './CampaignFormModal'
import CampaignImportModal from './CampaignImportModal'
import { objectiveLabel } from './campaignFormat'
import './campaigns.css'

/**
 * Campaigns list. Loads GET campaigns/list on open; a row opens the campaign (its ad sets).
 * Used in: routes/index.jsx (lazy-loaded route for urls.campaigns).
 */
export default function Campaigns() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const [campaigns, setCampaigns] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  // Whether the bulk upload dialog (Excel / CSV, one ad set per row) is open.
  const [importing, setImporting] = useState(false)
  // The list request (cancelled when the page closes).
  const request = useLatestRequest()
  // The delete dialog (components/shared/ConfirmationModal).
  const { confirmDelete, dialog } = useConfirmation()

  /**
   * Loads the campaign list; `quiet` (the automatic refresh) shows no error, the list on screen just stays.
   * Used in: this file (mount effect, auto refresh).
   */
  const load = useCallback(
    async ({ quiet = false } = {}) => {
      try {
        setCampaigns(await request(fetchCampaigns()).unwrap())
        setLoading(false)
      } catch (message) {
        if (isAbortError(message)) return
        if (!quiet) errorToast(message)
        setLoading(false)
      }
    },
    [request],
  )

  useEffect(() => {
    load()
  }, [load])

  // Keeps the list current (every 30 seconds and when the tab returns); skipped while a dialog is open.
  useAutoRefresh(() => {
    if (!creating && !importing) load({ quiet: true })
  })

  /**
   * Opens the delete dialog for a campaign: it names the campaign and its ad sets, and deletes them when confirmed (a campaign with
   * ad sets also asks for its name to be typed). Used in: this file (row delete button).
   */
  const onDelete = (campaign) =>
    confirmDelete({
      recordType: t('campaigns.record'),
      recordName: campaign.name,
      impacts: campaign.adSetCount > 0 ? [{ label: t('campaigns.adSetNoun', { count: campaign.adSetCount }), count: campaign.adSetCount }] : [],
      consequences: [t('campaigns.deleteConsequence')],
      requireText: campaign.adSetCount > 0 ? campaign.name : '',
      confirmLabel: t('campaigns.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteCampaign(campaign.id)).unwrap()
        setCampaigns((current) => current.filter((item) => item.id !== campaign.id))
      },
      successMessage: t('campaigns.deleted'),
    })

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('admin.nav.campaigns')}</h1>
          <p>{t('campaigns.subtitle')}</p>
        </div>
        <div className="btn-row">
          <Link to={urls.campaignReports} className="btn btn-outline">
            <ChartColumn size={16} aria-hidden="true" /> {t('campaigns.reports.open')}
          </Link>
          <button type="button" className="btn btn-outline" onClick={() => setImporting(true)}>
            <Upload size={16} aria-hidden="true" /> {t('campaignImport.button')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> {t('campaigns.new')}
          </button>
        </div>
      </div>

      <div className="card table-card">
        {loading ? (
          <div className="lazy-loader">
            <Loader label={t('campaigns.loading')} />
          </div>
        ) : campaigns.length === 0 ? (
          <div className="empty-state">
            <Megaphone />
            <strong>{t('campaigns.empty')}</strong>
            <span className="muted text-sm">{t('campaigns.emptyText')}</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('campaigns.campaign')}</th>
                  <th className="hide-xs">{t('campaigns.objective')}</th>
                  <th>{t('campaigns.adSets')}</th>
                  <th className="hide-sm">{t('campaigns.sent')}</th>
                  <th className="hide-sm">{t('campaigns.failed')}</th>
                  <th className="hide-xs">{t('team.created')}</th>
                  <th aria-label={t('team.actions')} />
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => (
                  <tr key={campaign.id} className="is-clickable" onClick={() => navigate(`${urls.campaigns}/${campaign.id}`)}>
                    <td>
                      <div className="campaign-name">
                        <Link to={`${urls.campaigns}/${campaign.id}`} onClick={(event) => event.stopPropagation()}>
                          {campaign.name}
                        </Link>
                        {campaign.running && <span className="badge badge-violet">{t('campaigns.adSetStatus.running')}</span>}
                      </div>
                      {campaign.description && <span className="muted text-sm">{campaign.description}</span>}
                    </td>
                    <td className="hide-xs">
                      <span className="badge badge-blue">{objectiveLabel(campaign.objective)}</span>
                    </td>
                    <td>{campaign.adSetCount}</td>
                    <td className="hide-sm">
                      {campaign.stats.sent} / {campaign.stats.total}
                    </td>
                    <td className="hide-sm">{campaign.stats.failed}</td>
                    <td className="hide-xs muted nowrap">{relativeTime(campaign.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={t('common.deleteName', { name: campaign.name })}
                        disabled={campaign.running}
                        onClick={(event) => {
                          event.stopPropagation()
                          onDelete(campaign)
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {creating && (
        <CampaignFormModal
          onClose={() => setCreating(false)}
          onSaved={(campaign) => navigate(`${urls.campaigns}/${campaign.id}`)}
        />
      )}
      {importing && <CampaignImportModal onImported={load} onClose={() => setImporting(false)} />}
      {dialog}
    </div>
  )
}
