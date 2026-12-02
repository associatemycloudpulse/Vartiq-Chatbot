// Roles & permissions page (superadmin and admin): choose a role, untick what it may no longer do, save. A restriction only takes
// access away from the role's built-in permissions; the profile permission is locked. A superadmin edits admins and agents, an
// admin edits agents only (the server decides which roles come back and enforces every change).
// Styled by ./roles.css. Rendered by src/routes/index.jsx at urls.roles inside AdminLayout, behind AdminOnly.
import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Loader, { ButtonSpinner } from 'components/shared/Loader/Loader'
import { pathObj } from 'services/apiPath'
import { getErrorMessage } from 'services/errorHandler'
import { apiGet, apiPut } from 'services/httpServices'
import { errorToast, successToast } from 'utils/toastMessage'
import './roles.css'

// Translation key of a permission name ('conversation:view' -> 'rolesPage.permission.conversation_view').
const permissionKey = (name) => `rolesPage.permission.${name.replace(':', '_')}`

/**
 * Roles & permissions page. Used in: routes/index.jsx (lazy-loaded route for urls.roles).
 */
export default function RolesPermissions() {
  const { t } = useTranslation()
  const [roles, setRoles] = useState(null)
  const [active, setActive] = useState('')
  // Names ticked for each role while editing: { [role]: Set }.
  const [draft, setDraft] = useState({})
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const list = (await apiGet(pathObj.ROLES)).data.data.roles
      setRoles(list)
      setActive((current) => current || list[0]?.role || '')
      setDraft(Object.fromEntries(list.map((entry) => [entry.role, new Set(entry.permissions.filter((p) => p.allowed).map((p) => p.name))])))
    } catch (err) {
      setRoles([])
      errorToast(getErrorMessage(err))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (!roles) return <Loader />
  const current = roles.find((entry) => entry.role === active)
  const ticked = draft[active] ?? new Set()
  const changed = current && current.permissions.some((p) => p.allowed !== ticked.has(p.name))

  const toggle = (name) => {
    setDraft((state) => {
      const next = new Set(state[active])
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return { ...state, [active]: next }
    })
  }

  const save = async () => {
    setSaving(true)
    try {
      const saved = (await apiPut(pathObj.ROLES, { role: active, permissions: [...ticked] })).data.data
      setRoles((list) => list.map((entry) => (entry.role === saved.role ? saved : entry)))
      successToast(t('rolesPage.saved'))
    } catch (err) {
      errorToast(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page rolesPage">
      <div className="pageHeader">
        <div>
          <h1>{t('admin.nav.roles')}</h1>
          <p>{t('rolesPage.intro')}</p>
        </div>
      </div>

      {!current ? (
        <p className="textSm">{t('rolesPage.none')}</p>
      ) : (
        <>
          <div className="rolesTabs" role="tablist" aria-label={t('rolesPage.rolesLabel')}>
            {roles.map((entry) => (
              <button key={entry.role} type="button" role="tab" aria-selected={entry.role === active} className={entry.role === active ? 'rolesTab isActive' : 'rolesTab'} onClick={() => setActive(entry.role)}>
                {t(`roles.${entry.role}`)}
              </button>
            ))}
          </div>

          <section className="rolesCard" aria-label={t(`roles.${active}`)}>
            <header className="rolesCardHead">
              <ShieldCheck size={18} aria-hidden="true" />
              <p>{t('rolesPage.roleHint', { role: t(`roles.${active}`) })}</p>
            </header>
            <ul className="rolesList">
              {current.permissions.map((permission) => (
                <li key={permission.name}>
                  <label className="checkbox rolesItem">
                    <input type="checkbox" checked={ticked.has(permission.name)} disabled={permission.locked || saving} onChange={() => toggle(permission.name)} />
                    <span>
                      <strong>{t(permissionKey(permission.name))}</strong>
                      {permission.locked && <small>{t('rolesPage.locked')}</small>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <footer className="rolesFoot">
              <button type="button" className="btn btnOutline" disabled={!changed || saving} onClick={() => setDraft((state) => ({ ...state, [active]: new Set(current.permissions.filter((p) => p.allowed).map((p) => p.name)) }))}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btnPrimary" disabled={!changed || saving} onClick={save}>
                {saving && <ButtonSpinner />}
                <span>{t('common.save')}</span>
              </button>
            </footer>
          </section>
        </>
      )}
    </div>
  )
}
