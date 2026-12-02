// Bulk campaign upload dialog (Excel .xlsx or CSV, one row per ad set; maximum file size 1 MB). Step 1: download a template and pick or
// drop a file. Step 2 – mapping: every column of the file is matched to a template column automatically and can be changed or skipped.
// Step 3 – preview: before anything is saved the server checks every row (cards, filters, a status table, the invalid rows as a CSV
// download); rows with the same campaign_key are grouped into one campaign. Then one click imports the valid rows as draft ad sets.
// Nothing is launched or sent, and there is no audience step: an imported ad set gets the default audience.
// Styled by ../contacts/contacts.css (the same dialog look as the contact upload). Rendered by pages/admin/campaigns/Campaigns.jsx.
import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, FileSpreadsheet, UploadCloud } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { ButtonSpinner } from 'components/shared/Loader/Loader'
import Modal from 'components/shared/Modal/Modal'
import { useAsyncAction } from 'helpers/asyncAction'
import {
  IMPORT_FIELDS,
  PREVIEW_FILTERS,
  REQUIRED_FIELDS,
  autoMap,
  buildPreview,
  chunkGroups,
  filterPreview,
  groupValidRows,
  invalidCsv,
  previewCounts,
  readCampaignsFile,
  rowsFromTable,
} from 'helpers/campaignImport'
import { assignField, chunkRows, downloadCsv } from 'helpers/contactImport'
import { useIdempotencyKey } from 'helpers/idempotencyKey'
import { checkCampaignImport, importCampaigns } from 'store/thunks/campaignThunk'
import { successToast } from 'utils/toastMessage'
import '../contacts/contacts.css'
import { cap } from 'helpers/classNames'


// Columns of the template, with whether each is required. Used in: this file (columns table).
const COLUMNS = IMPORT_FIELDS.map((field) => ({ field, required: REQUIRED_FIELDS.includes(field) }))

// Rows shown in the mapping sample. Used in: this file (sample table).
const PREVIEW_ROWS = 3

// Rows the preview table lists at first, and added by each "Show more". Used in: this file (status table).
const TABLE_PAGE = 100

// Most skipped rows listed in the result. Used in: this file (result).
const MAX_LISTED_ERRORS = 20

/**
 * Upload dialog. `onImported` runs after something was imported (the page reloads its list); `onClose` closes the dialog.
 * Used in: pages/admin/campaigns/Campaigns.jsx.
 */
export default function CampaignImportModal({ onImported, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const fileInput = useRef(null)
  // Idempotency keys for the import requests (helpers/idempotencyKey.js): a request sent again with the same rows — after a lost
  // connection, say — is replayed by the server instead of creating the campaigns twice.
  const { withKey, renew } = useIdempotencyKey()
  const [fileName, setFileName] = useState('')
  // The file's size in bytes: the server checks it again against the 1 MB limit with every request.
  const [fileSize, setFileSize] = useState(0)
  // The file as a table (first row = column titles), and the template column each file column is mapped to ('' = skipped).
  const [table, setTable] = useState(null)
  const [mapping, setMapping] = useState([])
  // Step 3: one entry per row once the server has checked them (null while mapping), the active filter and how many rows are listed.
  const [preview, setPreview] = useState(null)
  const [filter, setFilter] = useState('all')
  const [shown, setShown] = useState(TABLE_PAGE)
  const [readError, setReadError] = useState('')
  // Rows sent so far, for the progress bar.
  const [sent, setSent] = useState(0)
  // Totals of the finished import: { campaigns, adSets, skipped, errors, stopped } (null until something was imported).
  const [result, setResult] = useState(null)

  // Step 2 opens once a file with at least one ad set line was read.
  const mapStep = Boolean(table) && table.length > 1
  const titles = table?.[0] ?? []
  // The rows the current mapping gives, and the required columns no file column is mapped to.
  const { rows, missing } = useMemo(() => (table ? rowsFromTable(table, mapping) : { rows: [], missing: [] }), [table, mapping])
  // First filled cell of each column, shown beside its dropdown so the person can tell what the column holds.
  const samples = useMemo(
    () => (table?.[0] ?? []).map((_, column) => String(table.slice(1).find((line) => String(line[column] ?? '').trim())?.[column] ?? '').trim()),
    [table],
  )
  const columnName = (column) => String(titles[column] ?? '').trim() || t('campaignImport.columnN', { number: column + 1 })
  const skipped = titles.map((_, column) => column).filter((column) => !mapping[column])
  const mappedColumns = titles.map((_, column) => column).filter((column) => mapping[column])
  const rowCount = rows.length
  // Step 3: what the cards and the table show, and the rows the import sends (the valid ones).
  const counts = useMemo(() => previewCounts(preview ?? []), [preview])
  const visible = useMemo(() => filterPreview(preview ?? [], filter), [preview, filter])
  const validRows = counts.valid

  /**
   * Reads the chosen file and shows what it holds; a wrong type, a file over 1 MB or an unreadable file shows its message instead.
   * Used in: this file (file input, drop zone).
   */
  const onFile = async (file) => {
    if (!file) return
    setTable(null)
    setPreview(null)
    setResult(null)
    setReadError('')
    try {
      const read = await readCampaignsFile(file)
      // The name is shown only for a file that was accepted, so a refused .pdf never looks uploaded.
      setFileName(file.name)
      setFileSize(file.size)
      setTable(read.table)
      setMapping(autoMap(read.table[0]))
    } catch (error) {
      setFileName('')
      setFileSize(0)
      setReadError(error.message)
    }
  }

  /**
   * Back to step 1 to choose another file. Used in: this file (Back button).
   */
  const chooseAnother = () => {
    setTable(null)
    setPreview(null)
    setMapping([])
    setFileName('')
    setFileSize(0)
  }

  // Step 2 -> 3: the server checks the rows chunk by chunk (nothing is saved); the answers become the preview.
  const [runCheck, checking] = useAsyncAction(async () => {
    const results = []
    for (const chunk of chunkRows(rows)) {
      const answer = await dispatch(checkCampaignImport({ fileSize, rows: chunk })).unwrap()
      results.push(...answer.results)
    }
    setPreview(buildPreview(rows, results))
    setFilter('all')
    setShown(TABLE_PAGE)
  })

  /**
   * Downloads the rows that will not be imported with the reason of each. Used in: this file (button).
   */
  const downloadInvalid = () => downloadCsv('invalid-campaign-rows.csv', invalidCsv(preview, (reason) => t(`campaignImport.reason.${reason}`)))

  // Sends the valid rows, one request per few campaigns; a big campaign goes in parts that add to the campaign the first part made.
  // Stops at the first failed request and shows what was imported before it.
  const [runImport, importing] = useAsyncAction(async () => {
    const totals = { campaigns: 0, adSets: 0, skipped: 0, errors: [], stopped: false }
    const campaignIds = new Map()
    setSent(0)
    setResult(null)
    try {
      for (const request of chunkGroups(groupValidRows(preview))) {
        const entries = []
        for (const entry of request) {
          const campaignId = entry.continued ? campaignIds.get(entry.key) : undefined
          if (entry.continued && !campaignId) {
            // The first part of this campaign was not created, so there is nothing to add these rows to.
            totals.skipped += entry.rows.length
            totals.errors.push(...entry.rows.map((row) => ({ row: row._row, reason: 'campaign_not_created' })))
          } else entries.push({ ...entry, campaignId })
        }
        if (entries.length) {
          const body = { fileSize, campaigns: entries.map(({ campaignId, rows: groupRows }) => ({ ...(campaignId && { campaignId }), rows: groupRows })) }
          const answer = await dispatch(importCampaigns(withKey(body))).unwrap()
          answer.results.forEach((item, index) => {
            if (item.campaignId) campaignIds.set(entries[index].key, item.campaignId)
            totals.campaigns += item.createdCampaign ? 1 : 0
            totals.adSets += item.created
            totals.skipped += item.skipped
            totals.errors.push(...item.errors)
          })
        }
        setSent((done) => done + request.reduce((sum, entry) => sum + entry.rows.length, 0))
      }
    } catch (error) {
      totals.stopped = true
      throw error
    } finally {
      // Even when a request failed, what was imported before it is real: show it and refresh the list behind the dialog.
      if (totals.campaigns + totals.adSets + totals.skipped) {
        setResult({ ...totals, errors: [...totals.errors].sort((a, b) => a.row - b.row) })
        onImported?.(totals)
      }
    }
    renew()
    successToast(t('campaignImport.done', { count: totals.adSets }))
  })

  const step = !mapStep ? 'upload' : preview ? 'preview' : 'map'
  const canPreview = rowCount > 0 && !missing.length && !checking
  const canImport = validRows > 0 && !importing && !result
  const percent = validRows ? Math.round((sent / validRows) * 100) : 0

  return (
    <Modal title={t('campaignImport.title')} onClose={importing || checking ? () => {} : onClose} wide>
      <div className="form importForm">
        {/* Section: template downloads + which columns are required (step 1) */}
        {!mapStep && (
          <div className="importTemplates">
            <p className="muted textSm">{t('campaignImport.intro')}</p>
            <div className="btnRow">
              <a className="btn btnOutline btnSm" href="/templates/campaigns-template.xlsx" download>
                <Download size={14} /> {t('campaignImport.templateExcel')}
              </a>
              <a className="btn btnOutline btnSm" href="/templates/campaigns-template.csv" download>
                <Download size={14} /> {t('campaignImport.templateCsv')}
              </a>
            </div>
            <table className="table importColumns">
              <thead>
                <tr>
                  <th>{t('campaignImport.column')}</th>
                  <th>{t('campaignImport.required')}</th>
                  <th>{t('campaignImport.whatToEnter')}</th>
                </tr>
              </thead>
              <tbody>
                {COLUMNS.map(({ field, required }) => (
                  <tr key={field}>
                    <td>
                      <strong>{t(`campaignImport.fields.${field}.title`)}</strong>
                      {required && <span className="importRequired"> *</span>}
                    </td>
                    <td>
                      <span className={required ? 'badge badgeAmber' : 'badge'}>{required ? t('campaignImport.requiredYes') : t('campaignImport.requiredNo')}</span>
                    </td>
                    <td className="muted">{t(`campaignImport.fields.${field}.help`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Section: file picker (click or drop) (step 1) */}
        {!mapStep && (
          <div
            className="importDrop"
            role="button"
            tabIndex={0}
            onClick={() => fileInput.current?.click()}
            onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && fileInput.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault()
              if (!importing) onFile(event.dataTransfer.files[0])
            }}
          >
            {fileName ? <FileSpreadsheet size={28} /> : <UploadCloud size={28} />}
            <strong>{fileName || t('campaignImport.drop')}</strong>
            <span className="muted textSm">{t('campaignImport.dropHint')}</span>
            <span className="muted textSm">{t('campaignImport.maxSize')}</span>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={importing}
              onChange={(event) => {
                onFile(event.target.files[0])
                event.target.value = ''
              }}
            />
          </div>
        )}

        {readError && <p className="fieldError" role="alert">{t(readError)}</p>}
        {table && !mapStep && <p className="campaignReach">{t('campaignImport.noRows')}</p>}

        {/* Section: step 2 – mapping (every column to a template column, skipped columns, sample of the result) */}
        {step === 'map' && !result && (
          <div className="importMap">
            <p className="muted textSm">
              <FileSpreadsheet size={14} /> <strong>{fileName}</strong> · {t('campaignImport.mapIntro')}
            </p>

            <table className="table importColumns">
              <thead>
                <tr>
                  <th>{t('campaignImport.fileColumn')}</th>
                  <th>{t('campaignImport.sample')}</th>
                  <th>{t('campaignImport.mapTo')}</th>
                </tr>
              </thead>
              <tbody>
                {titles.map((_, column) => (
                  <tr key={column}>
                    <td>
                      <strong>{columnName(column)}</strong>
                    </td>
                    <td className="muted importSample">{samples[column] || '—'}</td>
                    <td>
                      <select
                        className="input"
                        aria-label={t('campaignImport.mapColumn', { column: columnName(column) })}
                        value={mapping[column] ?? ''}
                        disabled={importing}
                        onChange={(event) => setMapping((current) => assignField(current, column, event.target.value))}
                      >
                        <option value="">{t('campaignImport.skip')}</option>
                        {IMPORT_FIELDS.map((field) => (
                          // A column another file column already fills cannot be picked again: one file column per template column.
                          <option key={field} value={field} disabled={mapping.some((used, at) => at !== column && used === field)}>
                            {t(`campaignImport.fields.${field}.title`)}
                            {REQUIRED_FIELDS.includes(field) ? ' *' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {missing.length > 0 && (
              <p className="fieldError">{t('campaignImport.mapMissing', { fields: missing.map((field) => t(`campaignImport.fields.${field}.title`)).join(', ') })}</p>
            )}

            {/* Unmatched columns: they are left out of the import */}
            {skipped.length > 0 && (
              <div className="importUnmatched">
                <span className="muted textSm">{t('campaignImport.unmatched', { count: skipped.length })}</span>{' '}
                {skipped.map((column) => (
                  <span key={column} className="badge">
                    {columnName(column)}
                  </span>
                ))}
              </div>
            )}

            {/* Sample of the rows the mapping gives */}
            {rowCount > 0 && mappedColumns.length > 0 && (
              <div className="importPreview">
                <span className="formLabel">{t('campaignImport.preview', { count: Math.min(PREVIEW_ROWS, rowCount) })}</span>
                <table className="table importColumns">
                  <thead>
                    <tr>
                      {mappedColumns.map((column) => (
                        <th key={column}>{t(`campaignImport.fields.${mapping[column]}.title`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, PREVIEW_ROWS).map((row) => (
                      <tr key={row._row}>
                        {mappedColumns.map((column) => (
                          <td key={column}>{String(row[mapping[column]] ?? '').slice(0, 60) || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!missing.length && <p className="campaignReach">{rowCount ? t('campaignImport.found', { count: rowCount }) : t('campaignImport.noRows')}</p>}
          </div>
        )}

        {/* Section: step 3 – preview (cards, filters, status table, invalid-rows download) */}
        {step === 'preview' && !result && (
          <div className="importMap">
            <p className="muted textSm">
              <FileSpreadsheet size={14} /> <strong>{fileName}</strong> · {t('campaignImport.previewIntro')}
            </p>

            <div className="importCards">
              {['total', 'valid', 'invalid', 'campaigns', 'existing'].map((key) => (
                <div key={key} className={`importCard importCard${cap(key)}`}>
                  <strong>{counts[key]}</strong>
                  <span>{t(`campaignImport.cards.${key}`)}</span>
                </div>
              ))}
            </div>

            <div className="importFilters" role="group" aria-label={t('campaignImport.filterLabel')}>
              {PREVIEW_FILTERS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={filter === name ? 'btn btnPrimary btnSm' : 'btn btnOutline btnSm'}
                  aria-pressed={filter === name}
                  disabled={importing}
                  onClick={() => {
                    setFilter(name)
                    setShown(TABLE_PAGE)
                  }}
                >
                  {t(`campaignImport.filters.${name}`, { count: counts[name === 'all' ? 'total' : name] })}
                </button>
              ))}
              {counts.invalid > 0 && (
                <button type="button" className="btn btnOutline btnSm importDownload" onClick={downloadInvalid}>
                  <Download size={14} /> {t('campaignImport.downloadInvalid', { count: counts.invalid })}
                </button>
              )}
            </div>

            <div className="importStatusWrap">
              <table className="table importColumns">
                <thead>
                  <tr>
                    <th>{t('campaignImport.statusTable.row')}</th>
                    <th>{t('campaignImport.statusTable.campaign')}</th>
                    <th>{t('campaignImport.statusTable.adSet')}</th>
                    <th>{t('campaignImport.statusTable.objective')}</th>
                    <th>{t('campaignImport.statusTable.schedule')}</th>
                    <th>{t('campaignImport.statusTable.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(0, shown).map((entry) => (
                    <tr key={entry.row}>
                      <td className="muted">{entry.row}</td>
                      <td>
                        {entry.campaign || '—'}
                        {entry.key && <span className="muted textSm"> ({entry.key})</span>}
                      </td>
                      <td>{entry.adSet || '—'}</td>
                      <td>{entry.objective || '—'}</td>
                      <td>{entry.schedule || '—'}</td>
                      <td>
                        {entry.status === 'valid' && (
                          <span className={entry.existing ? 'badge badgeBlue' : 'badge badgeGreen'}>
                            {entry.existing ? t('campaignImport.status.existing') : t('campaignImport.status.valid')}
                          </span>
                        )}
                        {entry.status === 'invalid' && <span className="badge badgeRed">{t('campaignImport.status.invalid')}</span>}
                        {entry.reason && <span className="muted textSm"> {t(`campaignImport.reason.${entry.reason}`)}</span>}
                      </td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted">
                        {t('campaignImport.statusTable.empty')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {visible.length > shown && (
              <button type="button" className="btn btnOutline btnSm" onClick={() => setShown((count) => count + TABLE_PAGE)}>
                {t('campaignImport.showMore', { shown: Math.min(shown, visible.length), total: visible.length })}
              </button>
            )}

            {counts.valid === 0 ? (
              <p className="fieldError">{t('campaignImport.nothingValid')}</p>
            ) : (
              <>
                <p className="muted textSm">{t('campaignImport.audienceNote')}</p>
                {counts.existing > 0 && <p className="muted textSm">{t('campaignImport.existingHint')}</p>}
              </>
            )}
          </div>
        )}

        {importing && (
          <div className="importProgress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${percent}%` }} />
            <span>{t('campaignImport.progress', { sent, total: validRows })}</span>
          </div>
        )}

        {/* Section: import results */}
        {result && (
          <div className="importResult">
            {result.stopped && <p className="fieldError">{t('campaignImport.stopped')}</p>}
            <p>
              <span className="badge badgeGreen">{t('campaignImport.campaignsCreated', { count: result.campaigns })}</span>{' '}
              <span className="badge badgeBlue">{t('campaignImport.adSetsCreated', { count: result.adSets })}</span>{' '}
              {result.skipped > 0 && <span className="badge badgeAmber">{t('campaignImport.skipped', { count: result.skipped })}</span>}
            </p>
            {result.errors.length > 0 && (
              <ul className="importErrors">
                {result.errors.slice(0, MAX_LISTED_ERRORS).map((error) => (
                  <li key={`${error.row}-${error.reason}`}>{t('campaignImport.errorRow', { row: error.row, reason: t(`campaignImport.reason.${error.reason}`) })}</li>
                ))}
                {result.errors.length > MAX_LISTED_ERRORS && <li>{t('campaignImport.moreErrors', { count: result.errors.length - MAX_LISTED_ERRORS })}</li>}
              </ul>
            )}
          </div>
        )}

        <div className="btnRow isEnd">
          {step === 'map' && !result && (
            <button type="button" className="btn btnGhost" onClick={chooseAnother} disabled={checking}>
              <ArrowLeft size={14} /> {t('campaignImport.back')}
            </button>
          )}
          {step === 'preview' && !result && (
            <button type="button" className="btn btnGhost" onClick={() => setPreview(null)} disabled={importing}>
              <ArrowLeft size={14} /> {t('campaignImport.backToMapping')}
            </button>
          )}
          <button type="button" className="btn btnOutline" onClick={onClose} disabled={importing || checking}>
            {result ? t('common.close') : t('common.cancel')}
          </button>
          {!result && step === 'map' && (
            <button type="button" className="btn btnPrimary" disabled={!canPreview} onClick={() => runCheck()}>
              {checking && <ButtonSpinner />}
              <span>{t('campaignImport.next')}</span>
              {!checking && <ArrowRight size={14} />}
            </button>
          )}
          {!result && step === 'preview' && (
            <button type="button" className="btn btnPrimary" disabled={!canImport} onClick={() => runImport()}>
              {importing && <ButtonSpinner />}
              <span>{t('campaignImport.start', { count: validRows })}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
