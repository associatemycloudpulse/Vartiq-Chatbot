// Bulk contact upload dialog. Step 1: pick an Excel (.xlsx) or CSV file (template files in public/templates/* show the columns).
// Step 2 – mapping: every column of the file is matched to a contact field automatically, can be changed or skipped with a dropdown,
// the columns that will not be imported are listed, a sample of the contacts shows the result, and no two columns may fill one
// field.
// Step 3 – preview: before anything is saved the server checks every row (cards: total, valid, invalid, duplicates, existing; filters;
// a status table; the rows that will not be imported as a CSV download). Then an optional tag and one click import the valid rows.
// Big files go to the server in several requests while a progress bar fills; the result lists the rows that were skipped.
// Styled by ./contacts.css. Rendered by pages/admin/contacts/Contacts.jsx and pages/admin/campaigns/CampaignDetail.jsx.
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
  assignField,
  autoMap,
  buildPreview,
  chunkRows,
  downloadCsv,
  filterPreview,
  invalidCsv,
  previewCounts,
  readContactsFile,
  rowsFromTable,
} from 'helpers/contactImport'
import { checkContacts, importContacts } from 'store/thunks/contactThunk'
import { successToast } from 'utils/toastMessage'
import './contacts.css'
import { cap } from 'helpers/classNames'


// Columns of the template, with whether each is required. Used in: this file (columns table).
const COLUMNS = IMPORT_FIELDS.map((field) => ({ field, required: REQUIRED_FIELDS.includes(field) }))

// Contacts shown in the mapping preview. Used in: this file (preview).
const PREVIEW_ROWS = 3

// Rows the preview table lists at first, and added by each "Show more". Used in: this file (status table).
const TABLE_PAGE = 100

// Most skipped rows listed in the result. Used in: this file (result).
const MAX_LISTED_ERRORS = 20

/**
 * Upload dialog. `defaultTag` pre-fills the tag given to every imported contact (a campaign passes its name, so its ad set can
 * target exactly these contacts); `onImported` runs after contacts were added; `onClose` closes the dialog.
 * Used in: pages/admin/contacts/Contacts.jsx, pages/admin/campaigns/CampaignDetail.jsx.
 */
export default function ContactImportModal({ defaultTag = '', onImported, onClose }) {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const fileInput = useRef(null)
  const [fileName, setFileName] = useState('')
  // The file as a table (first row = column titles), and the field each column is mapped to ('' = skipped). null until a file is read.
  const [table, setTable] = useState(null)
  const [mapping, setMapping] = useState([])
  // Step 3: one entry per row once the server has checked them (null while mapping), the active filter and how many rows are listed.
  const [preview, setPreview] = useState(null)
  const [filter, setFilter] = useState('all')
  const [shown, setShown] = useState(TABLE_PAGE)
  const [readError, setReadError] = useState('')
  const [tag, setTag] = useState(defaultTag)
  // Rows sent so far, for the progress bar.
  const [sent, setSent] = useState(0)
  // Totals of the finished import: { created, updated, skipped, errors } (null until done).
  const [result, setResult] = useState(null)

  // Step 2 opens once a file with at least one contact line was read.
  const mapStep = Boolean(table) && table.length > 1
  const titles = table?.[0] ?? []
  // The contacts the current mapping gives, and the required fields no column is mapped to.
  const { rows, missing } = useMemo(() => (table ? rowsFromTable(table, mapping) : { rows: [], missing: [] }), [table, mapping])
  // First filled cell of each column, shown beside its dropdown so the person can tell what the column holds.
  const samples = useMemo(
    () => (table?.[0] ?? []).map((_, column) => String(table.slice(1).find((line) => String(line[column] ?? '').trim())?.[column] ?? '').trim()),
    [table],
  )
  const columnName = (column) => String(titles[column] ?? '').trim() || t('contactImport.columnN', { number: column + 1 })
  const skipped = titles.map((_, column) => column).filter((column) => !mapping[column])
  const mappedColumns = titles.map((_, column) => column).filter((column) => mapping[column])
  const rowCount = rows.length
  // Step 3: what the cards and the table show, and the rows the import sends (the valid ones).
  const counts = useMemo(() => previewCounts(preview ?? []), [preview])
  const visible = useMemo(() => filterPreview(preview ?? [], filter), [preview, filter])
  const importRows = useMemo(() => (preview ?? []).filter((entry) => entry.status === 'valid').map((entry) => entry.source), [preview])

  /**
   * Reads the chosen file and shows what it holds. Used in: this file (file input, drop zone).
   */
  const onFile = async (file) => {
    if (!file) return
    setTable(null)
    setPreview(null)
    setResult(null)
    setReadError('')
    try {
      const read = await readContactsFile(file)
      // The name is shown only for a file that was accepted, so a refused .pdf never looks uploaded.
      setFileName(file.name)
      setTable(read.table)
      setMapping(autoMap(read.table[0]))
    } catch (error) {
      setFileName('')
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
  }

  // Step 2 -> 3: the server checks the rows chunk by chunk (nothing is saved); the answers become the preview.
  const [runCheck, checking] = useAsyncAction(async () => {
    const results = []
    for (const chunk of chunkRows(rows)) {
      const answer = await dispatch(checkContacts({ contacts: chunk })).unwrap()
      results.push(...answer.results)
    }
    setPreview(buildPreview(rows, results))
    setFilter('all')
    setShown(TABLE_PAGE)
  })

  /**
   * Downloads the rows that will not be imported (invalid and duplicate) with the reason of each. Used in: this file (button).
   */
  const downloadInvalid = () => downloadCsv('invalid-contacts.csv', invalidCsv(preview, (reason) => t(`contactImport.reason.${reason}`)))

  // Sends the rows chunk by chunk, adding up the answers; stops at the first failed request and tells which rows were done.
  const [runImport, importing] = useAsyncAction(async () => {
    const totals = { created: 0, updated: 0, skipped: 0, errors: [] }
    setSent(0)
    setResult(null)
    try {
      for (const chunk of chunkRows(importRows)) {
        const answer = await dispatch(importContacts({ contacts: chunk, tag: tag.trim() })).unwrap()
        totals.created += answer.created
        totals.updated += answer.updated
        totals.skipped += answer.skipped
        totals.errors.push(...answer.errors)
        setSent((done) => done + chunk.length)
      }
    } finally {
      // Even when a chunk failed, what was added before it is real: show it and refresh the list behind the dialog.
      if (totals.created + totals.updated + totals.skipped) {
        setResult(totals)
        onImported?.(totals)
      }
    }
    successToast(t('contactImport.done', { count: totals.created + totals.updated }))
  })

  const step = !mapStep ? 'upload' : preview ? 'preview' : 'map'
  const canPreview = rowCount > 0 && !missing.length && !checking
  const canImport = importRows.length > 0 && !importing && !result
  const percent = importRows.length ? Math.round((sent / importRows.length) * 100) : 0

  return (
    <Modal title={t('contactImport.title')} onClose={importing || checking ? () => {} : onClose} wide>
      <div className="form importForm">
        {/* Section: template downloads + which columns are required (step 1) */}
        {!mapStep && (
        <div className="importTemplates">
          <p className="muted textSm">{t('contactImport.intro')}</p>
          <div className="btnRow">
            <a className="btn btnOutline btnSm" href="/templates/contacts-template.xlsx" download>
              <Download size={14} /> {t('contactImport.templateExcel')}
            </a>
            <a className="btn btnOutline btnSm" href="/templates/contacts-template.csv" download>
              <Download size={14} /> {t('contactImport.templateCsv')}
            </a>
          </div>
          <table className="table importColumns">
            <thead>
              <tr>
                <th>{t('contactImport.column')}</th>
                <th>{t('contactImport.required')}</th>
                <th>{t('contactImport.whatToEnter')}</th>
              </tr>
            </thead>
            <tbody>
              {COLUMNS.map(({ field, required }) => (
                <tr key={field}>
                  <td>
                    <strong>{t(`contactImport.fields.${field}.title`)}</strong>
                    {required && <span className="importRequired"> *</span>}
                  </td>
                  <td>
                    <span className={required ? 'badge badgeAmber' : 'badge'}>{required ? t('contactImport.requiredYes') : t('contactImport.requiredNo')}</span>
                  </td>
                  <td className="muted">{t(`contactImport.fields.${field}.help`)}</td>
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
          <strong>{fileName || t('contactImport.drop')}</strong>
          <span className="muted textSm">{t('contactImport.dropHint')}</span>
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

        {readError && <p className="fieldError">{t(readError)}</p>}
        {table && !mapStep && <p className="campaignReach">{t('contactImport.noRows')}</p>}

        {/* Section: step 2 – mapping (every column to a field, skipped columns, sample of the result) */}
        {step === 'map' && !result && (
          <div className="importMap">
            <p className="muted textSm">
              <FileSpreadsheet size={14} /> <strong>{fileName}</strong> · {t('contactImport.mapIntro')}
            </p>

            <table className="table importColumns">
              <thead>
                <tr>
                  <th>{t('contactImport.fileColumn')}</th>
                  <th>{t('contactImport.sample')}</th>
                  <th>{t('contactImport.mapTo')}</th>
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
                        aria-label={t('contactImport.mapColumn', { column: columnName(column) })}
                        value={mapping[column] ?? ''}
                        disabled={importing}
                        onChange={(event) => setMapping((current) => assignField(current, column, event.target.value))}
                      >
                        <option value="">{t('contactImport.skip')}</option>
                        {IMPORT_FIELDS.map((field) => (
                          // A field another column already fills cannot be picked again: one column per field.
                          <option key={field} value={field} disabled={mapping.some((used, at) => at !== column && used === field)}>
                            {t(`contactImport.fields.${field}.title`)}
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
              <p className="fieldError">{t('contactImport.mapMissing', { fields: missing.map((field) => t(`contactImport.fields.${field}.title`)).join(', ') })}</p>
            )}

            {/* Unmatched columns: they are left out of the import */}
            {skipped.length > 0 && (
              <div className="importUnmatched">
                <span className="muted textSm">{t('contactImport.unmatched', { count: skipped.length })}</span>{' '}
                {skipped.map((column) => (
                  <span key={column} className="badge">
                    {columnName(column)}
                  </span>
                ))}
              </div>
            )}

            {/* Sample of the contacts the mapping gives */}
            {rowCount > 0 && mappedColumns.length > 0 && (
              <div className="importPreview">
                <span className="formLabel">{t('contactImport.preview', { count: Math.min(PREVIEW_ROWS, rowCount) })}</span>
                <table className="table importColumns">
                  <thead>
                    <tr>
                      {mappedColumns.map((column) => (
                        <th key={column}>{t(`contactImport.fields.${mapping[column]}.title`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, PREVIEW_ROWS).map((row) => (
                      <tr key={row._row}>
                        {mappedColumns.map((column) => (
                          <td key={column}>{row[mapping[column]] || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!missing.length && <p className="campaignReach">{rowCount ? t('contactImport.found', { count: rowCount }) : t('contactImport.noRows')}</p>}
          </div>
        )}

        {/* Section: step 3 – preview (cards, filters, status table, invalid-records download) */}
        {step === 'preview' && !result && (
          <div className="importMap">
            <p className="muted textSm">
              <FileSpreadsheet size={14} /> <strong>{fileName}</strong> · {t('contactImport.previewIntro')}
            </p>

            <div className="importCards">
              {[
                ['total', 'total'],
                ['valid', 'valid'],
                ['invalid', 'invalid'],
                ['duplicate', 'duplicates'],
                ['existing', 'existing'],
              ].map(([key, label]) => (
                <div key={key} className={`importCard importCard${cap(key)}`}>
                  <strong>{counts[key]}</strong>
                  <span>{t(`contactImport.cards.${label}`)}</span>
                </div>
              ))}
            </div>

            <div className="importFilters" role="group" aria-label={t('contactImport.filterLabel')}>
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
                  {t(`contactImport.filters.${name}`, { count: counts[name === 'all' ? 'total' : name] })}
                </button>
              ))}
              {counts.invalid + counts.duplicate > 0 && (
                <button type="button" className="btn btnOutline btnSm importDownload" onClick={downloadInvalid}>
                  <Download size={14} /> {t('contactImport.downloadInvalid', { count: counts.invalid + counts.duplicate })}
                </button>
              )}
            </div>

            <div className="importStatusWrap">
              <table className="table importColumns">
                <thead>
                  <tr>
                    <th>{t('contactImport.statusTable.row')}</th>
                    <th>{t('contactImport.fields.name.title')}</th>
                    <th>{t('contactImport.fields.email.title')}</th>
                    <th>{t('contactImport.fields.phone.title')}</th>
                    <th>{t('contactImport.statusTable.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(0, shown).map((entry) => (
                    <tr key={entry.row}>
                      <td className="muted">{entry.row}</td>
                      <td>{entry.name || '—'}</td>
                      <td>{entry.email || '—'}</td>
                      <td>{entry.phone || '—'}</td>
                      <td>
                        {entry.status === 'valid' && (
                          <span className={entry.existing ? 'badge badgeBlue' : 'badge badgeGreen'}>
                            {entry.existing ? t('contactImport.status.existing') : t('contactImport.status.valid')}
                          </span>
                        )}
                        {entry.status === 'invalid' && <span className="badge badgeRed">{t('contactImport.status.invalid')}</span>}
                        {entry.status === 'duplicate' && <span className="badge badgeAmber">{t('contactImport.status.duplicate')}</span>}
                        {entry.reason && <span className="muted textSm"> {t(`contactImport.reason.${entry.reason}`)}</span>}
                      </td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={5} className="muted">
                        {t('contactImport.statusTable.empty')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {visible.length > shown && (
              <button type="button" className="btn btnOutline btnSm" onClick={() => setShown((count) => count + TABLE_PAGE)}>
                {t('contactImport.showMore', { shown: Math.min(shown, visible.length), total: visible.length })}
              </button>
            )}

            {counts.valid === 0 && <p className="fieldError">{t('contactImport.nothingValid')}</p>}
          </div>
        )}

        {/* Section: tag + progress + result */}
        {step === 'preview' && importRows.length > 0 && !result && (
          <label className="formField">
            <span className="formLabel">{t('contactImport.tag')}</span>
            <input className="input" value={tag} maxLength={40} disabled={importing} onChange={(event) => setTag(event.target.value)} />
            <span className="muted textSm">{t('contactImport.tagHint')}</span>
          </label>
        )}

        {importing && (
          <div className="importProgress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${percent}%` }} />
            <span>{t('contactImport.progress', { sent, total: importRows.length })}</span>
          </div>
        )}

        {result && (
          <div className="importResult">
            <p>
              <span className="badge badgeGreen">{t('contactImport.created', { count: result.created })}</span>{' '}
              <span className="badge badgeBlue">{t('contactImport.updated', { count: result.updated })}</span>{' '}
              {result.skipped > 0 && <span className="badge badgeAmber">{t('contactImport.skipped', { count: result.skipped })}</span>}
            </p>
            {result.errors.length > 0 && (
              <ul className="importErrors">
                {result.errors.slice(0, MAX_LISTED_ERRORS).map((error) => (
                  <li key={`${error.row}-${error.reason}`}>
                    {t('contactImport.errorRow', { row: error.row, reason: t(`contactImport.reason.${error.reason}`), email: error.email || '—' })}
                  </li>
                ))}
                {result.errors.length > MAX_LISTED_ERRORS && <li>{t('contactImport.moreErrors', { count: result.errors.length - MAX_LISTED_ERRORS })}</li>}
              </ul>
            )}
          </div>
        )}

        <div className="btnRow isEnd">
          {step === 'map' && !result && (
            <button type="button" className="btn btnGhost" onClick={chooseAnother} disabled={checking}>
              <ArrowLeft size={14} /> {t('contactImport.back')}
            </button>
          )}
          {step === 'preview' && !result && (
            <button type="button" className="btn btnGhost" onClick={() => setPreview(null)} disabled={importing}>
              <ArrowLeft size={14} /> {t('contactImport.backToMapping')}
            </button>
          )}
          <button type="button" className="btn btnOutline" onClick={onClose} disabled={importing || checking}>
            {result ? t('common.close') : t('common.cancel')}
          </button>
          {!result && step === 'map' && (
            <button type="button" className="btn btnPrimary" disabled={!canPreview} onClick={() => runCheck()}>
              {checking && <ButtonSpinner />}
              <span>{t('contactImport.next')}</span>
              {!checking && <ArrowRight size={14} />}
            </button>
          )}
          {!result && step === 'preview' && (
            <button type="button" className="btn btnPrimary" disabled={!canImport} onClick={() => runImport()}>
              {importing && <ButtonSpinner />}
              <span>{t('contactImport.start', { count: importRows.length })}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
