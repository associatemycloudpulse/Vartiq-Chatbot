// General tab of Settings: the workspace name, the language the server answers in, the auto-resolve rule that
// closes conversations nobody has written in for a while (optionally telling the customer first), and the SLA targets
// (how fast the team should reply first and resolve).
// Styled by ./settings.css (.settings-form, .settings-rule) and the shared form styles.
// Rendered by pages/admin/settings/Settings.jsx when the "General" tab is active.
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import Loader, { ButtonSpinner } from 'components/shared/Loader/Loader'
import { useAsyncAction } from 'helpers/asyncAction'
import { fetchSession } from 'store/thunks/authThunk'
import { fetchWorkspace, saveWorkspace } from 'store/thunks/workspaceThunk'
import { successToast } from 'utils/toastMessage'

// Units of the auto-resolve period and their length in minutes (label: `units.<id>` in locales/en.json). Must match the
// server's constant.autoResolve. Used in: this file (periodError, the unit select).
const UNITS = [
  { id: 'minutes', minutes: 1 },
  { id: 'hours', minutes: 60 },
  { id: 'days', minutes: 1440 },
]
// Shortest and longest period (minutes / days) and longest closing message (characters), as the server allows them.
// Used in: this file (periodError, the textarea).
const MIN_MINUTES = 10
const MAX_DAYS = 999
const MESSAGE_MAX = 1000
// Longest SLA target in minutes (30 days), as the server allows it. Used in: this file (slaError).
const SLA_MAX_MINUTES = 30 * 1440
// Fewest and most open conversations one agent may hold, and the starting value, as the server allows them (constant.assignment).
// Used in: this file (maxActiveError, loading the saved value).
const ACTIVE_MIN = 1
const ACTIVE_MAX = 100
const ACTIVE_DEFAULT = 10

/**
 * Why the limit of open conversations per agent is not allowed (a translation key, rendered with { min, max }), or "" when it is fine.
 * Used in: this file (validation on save and under the field).
 */
function maxActiveError(value) {
  const number = Number(value)
  return String(value).trim() !== '' && Number.isInteger(number) && number >= ACTIVE_MIN && number <= ACTIVE_MAX ? '' : 'settings.general.maxActiveInvalid'
}

/**
 * A number of minutes as the largest unit that divides it evenly: 90 -> { value: "90", unit: "minutes" }, 120 -> { value: "2", unit: "hours" }.
 * Used in: this file (loading the saved SLA targets).
 */
function toParts(minutes) {
  const unit = [...UNITS].reverse().find((item) => minutes % item.minutes === 0) ?? UNITS[0]
  return { value: String(minutes / unit.minutes), unit: unit.id }
}

/**
 * Minutes in a { value, unit } pair, or NaN when the value is not a whole number.
 * Used in: this file (slaError, save).
 */
function toMinutes({ value, unit }) {
  const number = Number(value)
  return Number.isInteger(number) ? number * (UNITS.find((item) => item.id === unit)?.minutes ?? 1) : NaN
}

/**
 * Why an SLA target is not allowed (a translation key), or "" when it is fine.
 * Used in: this file (validation on save and under the fields).
 */
function slaError(parts) {
  const minutes = toMinutes(parts)
  if (!(minutes >= 1) || minutes > SLA_MAX_MINUTES) return 'settings.general.slaInvalid'
  return ""
}

/**
 * Why the period is not allowed (a translation key, rendered with { min, max }), or '' when it is fine.
 * Used in: this file (validation on save and under the field).
 */
function periodError({ value, unit }) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1) return 'settings.general.wholeNumber'
  const minutes = number * (UNITS.find((item) => item.id === unit)?.minutes ?? 1)
  if (minutes < MIN_MINUTES || minutes > MAX_DAYS * 1440) return 'settings.general.periodRange'
  return ''
}

/**
 * A language code as a readable name in its own language ("en" -> "English"), or the code itself.
 * Used in: this file (language select).
 */
function languageName(code) {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/**
 * General tab: loads GET workspace, edits it and saves it with PUT workspace/update. Admin only (the whole Settings
 * page is). After a save the session is read again, because the new workspace name shows in the dashboard header.
 * Used in: pages/admin/settings/Settings.jsx.
 */
export default function GeneralTab() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  // Loaded settings as the form edits them, the languages on offer, and the load / save state.
  const [form, setForm] = useState(null)
  const [languages, setLanguages] = useState([])
  const [loadError, setLoadError] = useState('')
  /**
   * Saves the workspace settings and refreshes the session (the name shows in the dashboard header). One save at a
   * time; `saving` drives the button spinner. Used in: this file (onSubmit, after validation).
   */
  const [save, saving] = useAsyncAction(async () => {
    const rule = form.autoResolve
    const { sla } = form
    // The period is only checked while the rule is on; a switched-off rule keeps its last valid number.
    const autoResolve = { ...rule, value: periodError(rule) ? 7 : Number(rule.value), unit: periodError(rule) ? 'days' : rule.unit }
    // Like the auto-resolve period, the targets are only checked while the SLA is on; a switched-off one keeps defaults.
    const slaBody = {
      enabled: sla.enabled,
      firstResponseMinutes: slaError(sla.first) ? 15 : toMinutes(sla.first),
      resolutionMinutes: slaError(sla.resolve) ? 1440 : toMinutes(sla.resolve),
    }
    const assignment = { maxActiveConversations: maxActiveError(form.maxActive) ? ACTIVE_DEFAULT : Number(form.maxActive) }
    await dispatch(saveWorkspace({ name: form.name.trim(), language: form.language, autoResolve, sla: slaBody, assignment })).unwrap()
    dispatch(fetchSession())
    successToast(t('settings.general.saved'))
  })
  // Per-field validation messages.
  const [errors, setErrors] = useState({})

  useEffect(() => {
    let active = true
    const request = dispatch(fetchWorkspace())
    request
      .unwrap()
      .then(({ settings, languages: available }) => {
        if (!active) return
        setForm({
          name: settings.name,
          language: settings.language,
          autoResolve: { ...settings.autoResolve, value: String(settings.autoResolve.value) },
          sla: { enabled: settings.sla.enabled, first: toParts(settings.sla.firstResponseMinutes), resolve: toParts(settings.sla.resolutionMinutes) },
          maxActive: String(settings.assignment?.maxActiveConversations ?? ACTIVE_DEFAULT),
        })
        setLanguages(available)
      })
      .catch((message) => active && setLoadError(message))
    return () => {
      active = false
      request.abort()
    }
  }, [dispatch])

  if (loadError) return <p className="field-error">{t(loadError)}</p>
  if (!form) return <Loader label={t('settings.general.loading')} />

  const rule = form.autoResolve
  const { sla } = form

  /**
   * Returns an onChange handler for a top-level field (workspace name, language).
   * Used in: this file (name input, language select).
   */
  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * Returns an onChange handler for one auto-resolve field (checkboxes use `checked`, the rest `value`).
   * Used in: this file (rule inputs).
   */
  const updateRule = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value
    setForm((current) => ({ ...current, autoResolve: { ...current.autoResolve, [field]: value } }))
    setErrors((current) => ({ ...current, autoResolve: undefined }))
  }

  /**
   * Returns an onChange handler for one SLA field: `enabled`, or `first` / `resolve` with its `value` or `unit`.
   * Used in: this file (SLA inputs).
   */
  const updateSla = (field, part) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value
    setForm((current) => ({
      ...current,
      sla: { ...current.sla, ...(part ? { [field]: { ...current.sla[field], [part]: value } } : { [field]: value }) },
    }))
    setErrors((current) => ({ ...current, sla: undefined }))
  }

  /**
   * Validates, then saves the workspace settings and refreshes the session.
   * Used in: this file (form onSubmit / "Save settings" button).
   */
  const onSubmit = (event) => {
    event.preventDefault()
    const nextErrors = {}
    if (form.name.trim().length < 2) nextErrors.name = 'settings.general.nameShort'
    if (rule.enabled && periodError(rule)) nextErrors.autoResolve = periodError(rule)
    if (sla.enabled && (slaError(sla.first) || slaError(sla.resolve))) nextErrors.sla = slaError(sla.first) || slaError(sla.resolve)
    if (maxActiveError(form.maxActive)) nextErrors.maxActive = maxActiveError(form.maxActive)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    save()
  }

  return (
    <form className="form settings-form" onSubmit={onSubmit} noValidate>
      {/* Section: workspace name and language */}
      <div className="form-row">
        <label className="form-field">
          <span className="form-label">{t('settings.general.workspaceName')}</span>
          <input className={errors.name ? 'input has-error' : 'input'} name="name" value={form.name} onChange={update('name')} maxLength={80} />
          {errors.name && <span className="field-error">{t(errors.name)}</span>}
        </label>
        <label className="form-field">
          <span className="form-label">{t('settings.general.language')}</span>
          <select className="select" name="language" value={form.language} onChange={update('language')}>
            {languages.map((code) => (
              <option key={code} value={code}>
                {languageName(code)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Section: auto-resolve rule */}
      <fieldset className="settings-rule">
        <legend>{t('thread.autoResolve')}</legend>
        <label className="checkbox">
          <input type="checkbox" checked={rule.enabled} onChange={updateRule('enabled')} />
          <span>{t('settings.general.autoResolveToggle')}</span>
        </label>

        {rule.enabled && (
          <>
            <div className="form-field">
              <span className="form-label">{t('settings.general.resolveAfter')}</span>
              <div className="settings-rule-period">
                <input
                  className={errors.autoResolve ? 'input has-error' : 'input'}
                  inputMode="numeric"
                  value={rule.value}
                  onChange={updateRule('value')}
                  aria-label={t('settings.general.numberLabel')}
                />
                <select className="select" value={rule.unit} onChange={updateRule('unit')} aria-label={t('settings.general.unit')}>
                  {UNITS.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {t(`units.${unit.id}`)}
                    </option>
                  ))}
                </select>
              </div>
              {errors.autoResolve && (
                <span className="field-error">{t(errors.autoResolve, { min: MIN_MINUTES, max: MAX_DAYS })}</span>
              )}
              <span className="muted text-sm">{t('settings.general.withoutMessage')}</span>
            </div>

            <label className="checkbox">
              <input type="checkbox" checked={rule.ignoreWaiting} onChange={updateRule('ignoreWaiting')} />
              <span>{t('settings.general.ignoreWaiting')}</span>
            </label>

            <label className="form-field">
              <span className="form-label">{t('settings.general.closingMessage')}</span>
              <textarea className="textarea" rows={3} maxLength={MESSAGE_MAX} value={rule.message} onChange={updateRule('message')} />
              <span className="muted text-sm">
                {t('settings.general.closingHint')} {rule.message.length}/{MESSAGE_MAX}
              </span>
            </label>
          </>
        )}
      </fieldset>

      {/* Section: SLA targets */}
      <fieldset className="settings-rule">
        <legend>SLA</legend>
        <label className="checkbox">
          <input type="checkbox" checked={sla.enabled} onChange={updateSla("enabled")} />
          <span>{t('settings.general.slaToggle')}</span>
        </label>

        {sla.enabled && (
          <>
            {[
              { field: 'first', label: t('settings.general.firstWithin'), hint: t('settings.general.firstHint') },
              { field: 'resolve', label: t('settings.general.resolveWithin'), hint: t('settings.general.resolveHint') },
            ].map(({ field, label, hint }) => (
              <div className="form-field" key={field}>
                <span className="form-label">{label}</span>
                <div className="settings-rule-period">
                  <input
                    className={errors.sla && slaError(sla[field]) ? "input has-error" : "input"}
                    inputMode="numeric"
                    value={sla[field].value}
                    onChange={updateSla(field, "value")}
                    aria-label={`${label}: ${t('settings.general.number')}`}
                  />
                  <select className="select" value={sla[field].unit} onChange={updateSla(field, "unit")} aria-label={`${label}: ${t('settings.general.unit')}`}>
                    {UNITS.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {t(`units.${unit.id}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="muted text-sm">{hint}</span>
              </div>
            ))}
            {errors.sla && <span className="field-error">{t(errors.sla)}</span>}
          </>
        )}
      </fieldset>

      {/* Section: assignment rules (the most open conversations one agent may hold) */}
      <fieldset className="settings-rule">
        <legend>{t('settings.general.assignment')}</legend>
        <label className="form-field">
          <span className="form-label">{t('settings.general.maxActive')}</span>
          <input
            className={errors.maxActive ? 'input has-error' : 'input'}
            inputMode="numeric"
            value={form.maxActive}
            onChange={update('maxActive')}
            maxLength={3}
          />
          <span className="muted text-sm">{t('settings.general.maxActiveHint')}</span>
          {errors.maxActive && <span className="field-error">{t(errors.maxActive, { min: ACTIVE_MIN, max: ACTIVE_MAX })}</span>}
        </label>
      </fieldset>

      <div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving && <ButtonSpinner />}
          <span>{t('settings.general.save')}</span>
        </button>
      </div>
    </form>
  )
}
