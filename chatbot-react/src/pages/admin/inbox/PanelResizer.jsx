// PanelResizer: the thin vertical drag handle between two inbox panels. Drag it with the mouse, finger or pen (the pointer is
// captured, so the drag keeps working outside the handle), use the arrow keys / Home / End when it has focus, or double-click
// (Enter) to bring the panel back to its default width. It sits on the border line and takes no space of its own.
// Styled by ./conversations.css (.inboxResizer). Rendered by Conversations.jsx.
import { useRef } from 'react'
import { cap } from 'helpers/classNames'


// Keyboard step in px (Shift = larger step). Used in: this file (onKeyDown).
const STEP = 16
const BIG_STEP = 64

/**
 * `side` is the panel the handle resizes: 'list' grows when dragged right, 'contact' grows when dragged left.
 * `limits` is { min, max } in px, `onChange(width)` receives the wanted width (the caller clamps it) and `onDragChange(bool)`
 * tells the page a drag started / ended.
 * Used in: Conversations.jsx (one per side panel).
 */
export default function PanelResizer({ side, label, value, limits, defaultValue, onChange, onReset, onDragChange }) {
  const drag = useRef(null)
  // Dragging right makes the list wider but the contact panel narrower.
  const direction = side === 'list' ? 1 : -1

  const onPointerDown = (event) => {
    if (event.button !== 0) return
    // No text selection starts from the press.
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, width: value }
    onDragChange(true)
  }
  const onPointerMove = (event) => {
    if (drag.current) onChange(drag.current.width + (event.clientX - drag.current.x) * direction)
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    onDragChange(false)
  }
  const onKeyDown = (event) => {
    const step = event.shiftKey ? BIG_STEP : STEP
    const moves = {
      ArrowLeft: -step * direction,
      ArrowRight: step * direction,
    }
    if (event.key in moves) onChange(value + moves[event.key])
    else if (event.key === 'Home') onChange(limits.min)
    else if (event.key === 'End') onChange(limits.max)
    else if (event.key === 'Enter') onReset()
    else return
    event.preventDefault()
  }

  return (
    <div
      className={`inboxResizer is${cap(side)}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuetext={`${value}px (default ${defaultValue}px)`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  )
}
