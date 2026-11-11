// OtpInput: row of single-digit boxes for verification codes (type, paste, backspace, arrow keys, SMS/email autofill).
// Styled by global `.otp-*` classes in `assets/css/style.css` (no own CSS file).
// Rendered by `pages/auth/forgotPassword/ForgotPassword.jsx` (password-reset code step).
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Verification code input. Props: `value` (digits typed so far), `onChange(nextValue)` (receives the string),
 * `length` (number of boxes, default 6), `hasError` (red boxes), `autoFocus`, `disabled`.
 * Digits are always filled left to right, so clicking a later empty box jumps to the first empty one.
 * Used in: `pages/auth/forgotPassword/ForgotPassword.jsx`
 */
export default function OtpInput({ value, onChange, length = 6, hasError, autoFocus, disabled }) {
  const { t } = useTranslation()
  const refs = useRef([])
  // True while write() moves focus to the box after the digits it just wrote. That box is still empty on this render,
  // so handleFocus must not send focus back to the first empty box (it would drop every second digit).
  const jumping = useRef(false)
  const digits = Array.from({ length }, (_, index) => value[index] ?? '')

  /**
   * Moves focus to box `index` (clamped to the first/last box).
   * Used in: this file (write, handleKeyDown, handleFocus).
   */
  const focusBox = (index, fromWrite = false) => {
    jumping.current = fromWrite
    refs.current[Math.max(0, Math.min(length - 1, index))]?.focus()
    jumping.current = false
  }

  /**
   * Writes the digits in `text` starting at box `index` (one typed digit, or a pasted/autofilled code),
   * then focuses the box after the last written digit.
   * Used in: this file (box onChange and onPaste).
   */
  const write = (index, text) => {
    const clean = text.replace(/\D/g, '')
    if (!clean) return
    const chars = value.split('')
    clean.split('').forEach((char, offset) => {
      if (index + offset < length) chars[index + offset] = char
    })
    onChange(chars.join('').slice(0, length))
    focusBox(index + clean.length, true)
  }

  /**
   * Backspace clears the current digit (or the previous one when the box is empty); arrows move between boxes.
   * Used in: this file (box onKeyDown).
   */
  const handleKeyDown = (event, index) => {
    if (event.key === 'Backspace') {
      event.preventDefault()
      if (digits[index]) onChange(value.slice(0, index) + value.slice(index + 1))
      else if (index > 0) {
        onChange(value.slice(0, index - 1) + value.slice(index))
        focusBox(index - 1)
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusBox(index - 1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusBox(index + 1)
    }
  }

  /**
   * Keeps digits contiguous (jumps to the first empty box) and selects the digit so typing replaces it.
   * Used in: this file (box onFocus).
   */
  const handleFocus = (event, index) => {
    if (!jumping.current && index > value.length) return focusBox(value.length)
    event.target.select()
  }

  return (
    <div className={hasError ? 'otp has-error' : 'otp'} role="group" aria-label={t('auth.reset.codeLabel')}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element
          }}
          className={digit ? 'otp-box is-filled' : 'otp-box'}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={t('auth.otp.digitOf', { index: index + 1, length })}
          value={digit}
          disabled={disabled}
          autoFocus={autoFocus && index === 0}
          onChange={(event) => {
            let text = event.target.value
            if (!text) return onChange(value.slice(0, index) + value.slice(index + 1))
            // Typed next to an existing digit instead of over it: keep only the new digit.
            if (digit && text.length === 2) text = text.startsWith(digit) ? text.slice(1) : text.slice(0, 1)
            write(index, text)
          }}
          onKeyDown={(event) => handleKeyDown(event, index)}
          onFocus={(event) => handleFocus(event, index)}
          onPaste={(event) => {
            event.preventDefault()
            write(index, event.clipboardData.getData('text'))
          }}
        />
      ))}
    </div>
  )
}
