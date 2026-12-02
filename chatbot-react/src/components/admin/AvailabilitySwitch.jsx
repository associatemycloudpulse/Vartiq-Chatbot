// The agent's own availability pill in the admin header: "● Online ⌄", opening a small menu with Online, Busy and Offline.
// Online takes new automatic assignments; Busy and Offline do not (the server decides, see services/assignmentService.js),
// and the whole team sees the choice live.
// Styled by layouts/dashboardLayout.css (.availability*). Rendered by components/admin/AdminHeader.jsx (agents only:
// admins do not answer customers).
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDispatch, useSelector } from 'react-redux'
import { useAsyncAction } from 'helpers/asyncAction'
import { updateAvailability } from 'store/thunks/authThunk'
import { cap } from 'helpers/classNames'


// Options in display order; labels are `availability.<value>` in locales/en.json. Used in: this file.
const OPTIONS = ['online', 'busy', 'offline']

/**
 * Availability dropdown. Takes no props: reads the signed-in user and the pushed team presence.
 * Used in: components/admin/AdminHeader.jsx.
 */
export default function AvailabilitySwitch() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const user = useSelector((store) => store.auth.user)
  // The team push is the live truth (it also follows a change made in another tab); the saved user is the fallback.
  // `availability` is what the agent chose; `presence` is what the team sees, which also follows the work: a chosen Online
  // shows Busy while the agent has an open chat and Online when they have none.
  const pushedAvailability = useSelector((store) => store.teamPresence.byId[user?.id]?.availability)
  const pushedPresence = useSelector((store) => store.teamPresence.byId[user?.id]?.presence)
  // While a change is being saved, `saving` is the option being saved, so the pill shows it at once.
  const [choose, saving] = useAsyncAction((value) => dispatch(updateAvailability(value)).unwrap(), { key: (value) => value })
  const current = typeof saving === 'string' ? saving : (pushedAvailability ?? user?.availability ?? 'online')
  const shown = typeof saving === 'string' ? saving : (pushedPresence ?? current)
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)

  // An open menu closes on a click elsewhere or Escape (focus then returns to the pill).
  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  /**
   * Closes the menu and saves the chosen availability unless it is the current one.
   * Used in: this file (menu options).
   */
  const pick = (value) => {
    setOpen(false)
    triggerRef.current?.focus()
    if (value !== current) choose(value)
  }

  return (
    <div className="availability" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`availabilityTrigger is${cap(shown)}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('availability.label')}: ${t(`availability.${shown}`)}`}
        title={t('availability.hint')}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="availabilityDot" aria-hidden="true" />
        <span className="availabilityLabel">{t(`availability.${shown}`)}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <ul className="availabilityMenu" role="menu" aria-label={t('availability.label')}>
          {OPTIONS.map((value) => (
            <li key={value} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={value === current}
                className={`availabilityOption is${cap(value)}`}
                onClick={() => pick(value)}
              >
                <span className="availabilityDot" aria-hidden="true" />
                <span className="availabilityOptionText">
                  <span>{t(`availability.${value}`)}</span>
                  {value === 'online' && <small>{t('availability.onlineHint')}</small>}
                </span>
                {value === current && <Check size={14} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
