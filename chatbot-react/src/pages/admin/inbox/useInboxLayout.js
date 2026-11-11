// Panel widths of the inbox (conversation list and contact details): the middle thread takes whatever is left. The widths and the
// collapsed state of the contact panel are kept in localStorage, so a refresh restores the last layout.
// Imported by: Conversations.jsx.
import { useCallback, useEffect, useState } from 'react'
import { INBOX_LAYOUT_KEY } from 'utils/constants/constants'

// Default / smallest / largest width in px of each side panel. Used in: this file and Conversations.jsx (resize handles).
export const LIST_WIDTH = { def: 360, min: 280, max: 520 }
export const CONTACT_WIDTH = { def: 300, min: 260, max: 380 }
// The message thread never gets narrower than this while a panel is dragged wider. Used in: this file (limitsFor).
const THREAD_MIN = 360

const clamp = (value, { min, max }) => Math.min(max, Math.max(min, Math.round(value)))

// Saved layout, or the defaults when nothing valid is saved. Used in: this file (useInboxLayout initial state).
const readLayout = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(INBOX_LAYOUT_KEY))
    return {
      list: Number.isFinite(saved?.list) ? clamp(saved.list, LIST_WIDTH) : LIST_WIDTH.def,
      contact: Number.isFinite(saved?.contact) ? clamp(saved.contact, CONTACT_WIDTH) : CONTACT_WIDTH.def,
      collapsed: saved?.collapsed === true,
    }
  } catch {
    return { list: LIST_WIDTH.def, contact: CONTACT_WIDTH.def, collapsed: false }
  }
}

/**
 * Layout state of the inbox. `attachBox` is a ref callback for the .inbox element (its width limits how wide a panel may get), `style` carries the
 * two widths as CSS variables for conversations.css, and `resizing` is true while a handle is being dragged.
 * Used in: Conversations.jsx.
 */
export function useInboxLayout() {
  const [layout, setLayout] = useState(readLayout)
  const [resizing, setResizing] = useState(false)
  // The .inbox element (set through `attachBox`) and its width, kept current while the window or the sidebar changes size.
  const [box, attachBox] = useState(null)
  const [boxWidth, setBoxWidth] = useState(Infinity)
  useEffect(() => {
    if (!box || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => setBoxWidth(box.clientWidth))
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])

  // Saved a moment after the last change, not on every mouse move of a drag.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(INBOX_LAYOUT_KEY, JSON.stringify(layout))
      } catch {
        // Storage full or blocked: the layout simply is not remembered.
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [layout])

  // Largest width a panel may take now: its own maximum, and never so wide that the thread falls below THREAD_MIN.
  const limitsFor = useCallback(
    (panel, current) => {
      const own = panel === 'list' ? LIST_WIDTH : CONTACT_WIDTH
      const other = panel === 'list' ? (current.collapsed ? 0 : current.contact) : current.list
      return { min: own.min, max: Math.max(own.min, Math.min(own.max, boxWidth - other - THREAD_MIN)) }
    },
    [boxWidth],
  )

  const setWidth = useCallback(
    (panel, width) => setLayout((current) => ({ ...current, [panel]: clamp(width, limitsFor(panel, current)) })),
    [limitsFor],
  )
  const resetWidth = useCallback((panel) => setLayout((current) => ({ ...current, [panel]: (panel === 'list' ? LIST_WIDTH : CONTACT_WIDTH).def })), [])
  const toggleContact = useCallback(() => setLayout((current) => ({ ...current, collapsed: !current.collapsed })), [])
  const resetLayout = useCallback(() => setLayout({ list: LIST_WIDTH.def, contact: CONTACT_WIDTH.def, collapsed: false }), [])

  const isDefault = layout.list === LIST_WIDTH.def && layout.contact === CONTACT_WIDTH.def && !layout.collapsed
  const style = { '--inbox-list-w': `${layout.list}px`, '--inbox-contact-w': `${layout.contact}px` }
  return { attachBox, style, layout, isDefault, resizing, setResizing, setWidth, resetWidth, toggleContact, resetLayout, limitsFor }
}
