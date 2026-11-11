// Campaign detail page: campaign summary and its ad sets, with create / edit / launch / cancel / delete per ad set.
// While an ad set is sending, the page refreshes every few seconds to show progress.
// Styled by ./campaigns.css. Rendered at '/admin/campaigns/:id' inside AdminLayout.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ChartColumn, Pencil, Plus, Rocket, Trash2, Undo2, Upload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useConfirmation } from 'components/shared/ConfirmationModal/useConfirmation'
import Loader from 'components/shared/Loader/Loader'
import { useAsyncAction, useLatestRequest } from 'helpers/asyncAction'
import { formatDateTime } from 'helpers/formatTime'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { urls } from 'routes/url'
import { cancelAdSet, countAudience, deleteAdSet, deleteCampaign, fetchCampaign, launchAdSet } from 'store/thunks/campaignThunk'
import { isAbortError } from 'services/errorHandler'
import { errorToast, successToast, warningToast } from 'utils/toastMessage'
import ContactImportModal from 'pages/admin/contacts/ContactImportModal'
import AdSetFormModal from './AdSetFormModal'
import CampaignFormModal from './CampaignFormModal'
import { adSetStatus, objectiveLabel } from './campaignFormat'
import './campaigns.css'

// How often the page reloads while an ad set is sending (ms). Used in: this file (polling effect).
const POLL_MS = 3000

/**
 * Campaign page. Loads POST campaigns/detail for the id in the URL.
 * Used in: routes/index.jsx (lazy-loaded route for '/admin/campaigns/:id').
 */
export default function CampaignDetail() {
  const { t } = useTranslation()
  const { id } = useParams()
  const dispatch = useDispatch()
  // Idempotency key for the submit below (helpers/idempotencyKey.js): a retried submit is not saved twice.
  const { withKey, renew } = useIdempotencyKey()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [missing, setMissing] = useState(false)
  // Ad set being edited ({} / undefined handling): null = closed, 'new' = create, otherwise the ad set object.
  const [adSetModal, setAdSetModal] = useState(null)
  const [editingCampaign, setEditingCampaign] = useState(false)
  // Whether the bulk contact upload dialog is open.
  const [importing, setImporting] = useState(false)
  // The campaign request: a new poll cancels the one still on its way, and leaving the page cancels the last one.
  const request = useLatestRequest()
  // The delete / launch dialogs (components/shared/ConfirmationModal).
  const { confirmDelete, confirmAction, dialog } = useConfirmation()

  /**
   * Loads the campaign and its ad sets. Used in: this file (mount effect, polling and after every change).
   */
  const load = useCallback(async () => {
    try {
      setData(await request(fetchCampaign(id)).unwrap())
    } catch (message) {
      if (isAbortError(message)) return
      setMissing(true)
      errorToast(message)
    }
  }, [request, id])

  useEffect(() => {
    load()
  }, [load])

  const sending = data?.adSets.some((adSet) => adSet.status === 'running') ?? false
  useEffect(() => {
    if (!sending) return undefined
    // Progress is only read while the tab is visible; a hidden tab makes no request.
    const timer = setInterval(() => {
      if (!document.hidden) load()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [sending, load])

  /**
   * Runs one ad-set action (cancel a scheduled send), toasts the result and reloads. One action at a time: `busyId` (the ad
   * set's id) disables that row while it runs, and repeated clicks are ignored.
   * Used in: this file (the Cancel button).
   */
  const [runAction, busyId] = useAsyncAction(
    async (adSet, thunk, success) => {
      const result = await dispatch(thunk(adSet.id)).unwrap()
      successToast(typeof success === 'function' ? success(result) : success)
      await load()
    },
    { key: (adSet) => adSet.id },
  )

  /**
   * Launches an ad set after its dialog is confirmed. The audience is counted first: with nobody to email the launch is not
   * attempted and the toast says how to fix it; otherwise the dialog names how many contacts get the email. `preparingId`
   * disables the row while the audience is counted.
   * Used in: this file (Launch button).
   */
  const [onLaunch, preparingId] = useAsyncAction(
    async (adSet) => {
      let count = null
      try {
        ;({ count } = await dispatch(countAudience(adSet.audience)).unwrap())
      } catch {
        // The count is only a check; the launch itself still reports real errors.
      }
      if (count === 0) {
        warningToast(t('campaigns.detail.noAudience'))
        return
      }
      const when = adSet.scheduledAt ? t('campaigns.detail.at', { time: formatDateTime(adSet.scheduledAt) }) : t('campaigns.detail.now')
      const who = count === null ? t('campaigns.detail.wholeAudience') : t('campaigns.detail.contacts', { count })
      confirmAction({
        title: adSet.scheduledAt ? t('campaigns.detail.scheduleTitle') : t('campaigns.detail.launchTitle'),
        recordType: t('campaigns.adSet.title'),
        recordName: adSet.name,
        message: t('campaigns.detail.launchMessage', { when, who }),
        confirmLabel: adSet.scheduledAt ? t('campaigns.detail.schedule') : t('campaigns.detail.launch'),
        onConfirm: async () => {
          // New key after a launch: cancelling makes the ad set a draft again, and launching it then must not replay this one.
          const result = await dispatch(launchAdSet(withKey({ id: adSet.id }))).unwrap()
          renew()
          await load()
          return result
        },
        successMessage: (result) => (result.scheduled ? t('campaigns.detail.scheduled') : t('campaigns.detail.sending')),
      })
    },
    { key: (adSet) => adSet.id },
  )

  /**
   * Opens the delete dialog for an ad set: it names the ad set and how many delivery records go with it.
   * Used in: this file (delete button).
   */
  const onDeleteAdSet = (adSet) =>
    confirmDelete({
      recordType: t('campaigns.adSet.title'),
      recordName: adSet.name,
      impacts: adSet.stats.total > 0 ? [{ label: t('campaigns.deliveryNoun', { count: adSet.stats.total }), count: adSet.stats.total }] : [],
      consequences: [t('campaigns.detail.deleteAdSetConsequence')],
      confirmLabel: t('campaigns.detail.deleteAdSetConfirm'),
      onConfirm: async () => {
        await dispatch(deleteAdSet(adSet.id)).unwrap()
        await load()
      },
      successMessage: t('campaigns.detail.adSetDeleted'),
    })

  /**
   * Opens the delete dialog for the whole campaign (its ad sets and delivery records go too, so its name has to be typed), then
   * returns to the list once it is deleted. Used in: this file (header button).
   */
  const onDeleteCampaign = () => {
    const { campaign: current, adSets: sets } = data
    const deliveries = sets.reduce((sum, adSet) => sum + adSet.stats.total, 0)
    confirmDelete({
      recordType: t('campaigns.record'),
      recordName: current.name,
      impacts: [
        ...(sets.length ? [{ label: t('campaigns.adSetNoun', { count: sets.length }), count: sets.length }] : []),
        ...(deliveries ? [{ label: t('campaigns.deliveryNoun', { count: deliveries }), count: deliveries }] : []),
      ],
      consequences: [t('campaigns.deleteConsequence')],
      requireText: sets.length ? current.name : '',
      confirmLabel: t('campaigns.deleteConfirm'),
      onConfirm: async () => {
        await dispatch(deleteCampaign(id)).unwrap()
        navigate(urls.campaigns, { replace: true })
      },
      successMessage: t('campaigns.deleted'),
    })
  }

  if (missing) {
    return (
      <div className="page">
        <div className="card empty-state">
          <strong>{t('campaigns.detail.notFound')}</strong>
          <Link to={urls.campaigns} className="link">
            {t('campaigns.detail.back')}
          </Link>
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="lazy-loader">
        <Loader label={t('campaigns.detail.loading')} />
      </div>
    )
  }

  const { campaign, adSets } = data

  return (
    <div className="page">
      <Link to={urls.campaigns} className="link campaign-back">
        <ArrowLeft size={16} /> {t('campaigns.detail.all')}
      </Link>

      <div className="page-header">
        <div>
          <h1>{campaign.name}</h1>
          <p>
            <span className="badge badge-blue">{objectiveLabel(campaign.objective)}</span>{' '}
            {campaign.description || t('campaigns.detail.noDescription')}
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn btn-outline" onClick={() => setEditingCampaign(true)}>
            <Pencil size={16} /> {t('common.edit')}
          </button>
          <button type="button" className="btn btn-danger" onClick={onDeleteCampaign} disabled={sending}>
            <Trash2 size={16} /> {t('common.delete')}
          </button>
          <Link to={`${urls.campaignReports}?campaign=${id}`} className="btn btn-outline">
            <ChartColumn size={16} aria-hidden="true" /> {t('campaigns.reports.view')}
          </Link>
          <button type="button" className="btn btn-outline" onClick={() => setImporting(true)}>
            <Upload size={16} /> {t('contactImport.forCampaign')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setAdSetModal('new')}>
            <Plus size={16} /> {t('campaigns.adSet.new')}
          </button>
        </div>
      </div>

      <div className="card table-card">
        {adSets.length === 0 ? (
          <div className="empty-state">
            <strong>{t('campaigns.detail.emptyTitle')}</strong>
            <span className="muted text-sm">{t('campaigns.detail.emptyText')}</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('campaigns.adSet.title')}</th>
                  <th className="hide-sm">{t('campaigns.adSet.audience')}</th>
                  <th>{t('contactPanel.status')}</th>
                  <th>{t('campaigns.detail.delivery')}</th>
                  <th aria-label={t('team.actions')} />
                </tr>
              </thead>
              <tbody>
                {adSets.map((adSet) => {
                  const status = adSetStatus(adSet)
                  const busy = busyId === adSet.id || preparingId === adSet.id
                  const { total, sent, failed } = adSet.stats
                  const sentPercent = total ? (sent / total) * 100 : 0
                  const failedPercent = total ? (failed / total) * 100 : 0
                  return (
                    <tr key={adSet.id}>
                      <td>
                        <strong>{adSet.name}</strong>
                        <span className="muted text-sm campaign-subject">{adSet.subject}</span>
                      </td>
                      <td className="hide-sm">
                        <div className="campaign-audience">
                          {adSet.audience.labels.map((label) => (
                            <span key={label} className="badge badge-blue tag-dot">
                              {label}
                            </span>
                          ))}
                          {adSet.audience.company && <span className="badge badge-violet">{adSet.audience.company}</span>}
                          {!adSet.audience.labels.length && !adSet.audience.company && (
                            <span className="muted text-sm">{t('campaigns.detail.everyone')}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                        {adSet.status === 'scheduled' && (
                          <span className="muted text-sm campaign-subject">{formatDateTime(adSet.scheduledAt)}</span>
                        )}
                      </td>
                      <td>
                        {adSet.status === 'draft' || adSet.status === 'scheduled' ? (
                          <span className="muted">—</span>
                        ) : (
                          <div className="campaign-progress">
                            <div className="campaign-progress-bar" aria-hidden="true">
                              <span className="is-sent" style={{ width: `${sentPercent}%` }} />
                              <span className="is-failed" style={{ width: `${failedPercent}%` }} />
                            </div>
                            <span className="text-sm">
                              {t('campaigns.detail.sentCount', { count: sent })}
                              {failed > 0 && (
                                <>
                                  , <span className="campaign-failed">{t('campaigns.detail.failedCount', { count: failed })}</span>
                                </>
                              )}{' '}
                              {t('campaigns.detail.ofTotal', { total })}
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="campaign-actions">
                          {adSet.status === 'draft' && (
                            <>
                              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onLaunch(adSet)}>
                                <Rocket size={14} /> {adSet.scheduledAt ? t('campaigns.detail.schedule') : t('campaigns.detail.launch')}
                              </button>
                              <button type="button" className="icon-btn" aria-label={t('team.editName', { name: adSet.name })} onClick={() => setAdSetModal(adSet)}>
                                <Pencil size={16} />
                              </button>
                            </>
                          )}
                          {adSet.status === 'scheduled' && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={busy}
                              onClick={() => runAction(adSet, cancelAdSet, t('campaigns.detail.cancelled'))}
                            >
                              <Undo2 size={14} /> {t('common.cancel')}
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={t('common.deleteName', { name: adSet.name })}
                            disabled={busy || adSet.status === 'running'}
                            onClick={() => onDeleteAdSet(adSet)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adSetModal && (
        <AdSetFormModal
          campaignId={id}
          adSet={adSetModal === 'new' ? undefined : adSetModal}
          onSaved={load}
          onClose={() => setAdSetModal(null)}
        />
      )}
      {/* Bulk upload: the contacts are tagged with the campaign's name, so an ad set can target exactly this list */}
      {importing && <ContactImportModal defaultTag={campaign.name.slice(0, 40)} onClose={() => setImporting(false)} />}
      {editingCampaign && (
        <CampaignFormModal campaign={campaign} onSaved={load} onClose={() => setEditingCampaign(false)} />
      )}
      {dialog}
    </div>
  )
}
