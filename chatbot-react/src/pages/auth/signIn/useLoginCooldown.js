// Courtesy lock for the sign-in form: after 5 wrong-password attempts the button stays disabled for 30 seconds.
// This runs in the browser only, so it does not stop a script; the server's rate limit does (see loginApi.js).
// Imported by: pages/auth/signIn/LoginForm.jsx.
import { useCallback, useEffect, useRef, useState } from 'react'

export const MAX_ATTEMPTS = 5
export const COOLDOWN_SECONDS = 30
// sessionStorage key holding the end of the lock (ms timestamp), so a page reload does not skip it.
const STORAGE_KEY = 'vartiq:signin-locked-until'

/**
 * Reads the saved lock end; 0 when none or unreadable (private mode, blocked storage).
 * Used in: this file (useLoginCooldown).
 */
const readLock = () => {
  try {
    return Number(sessionStorage.getItem(STORAGE_KEY)) || 0
  } catch {
    return 0
  }
}

/**
 * Saves (or, with 0, clears) the lock end; failures are ignored because the lock still works in memory.
 * Used in: this file (useLoginCooldown).
 */
const writeLock = (until) => {
  try {
    if (until) sessionStorage.setItem(STORAGE_KEY, String(until))
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable: keep the lock in memory only.
  }
}

/**
 * Counts failed sign-ins. Returns `secondsLeft` (0 when not locked), `locked`, `recordFailure()` (call after a wrong
 * password) and `reset()` (call after a successful sign-in).
 * Used in: pages/auth/signIn/LoginForm.jsx.
 */
export default function useLoginCooldown() {
  const [lockedUntil, setLockedUntil] = useState(() => (readLock() > Date.now() ? readLock() : 0))
  const [now, setNow] = useState(() => Date.now())
  const failures = useRef(0)

  // While locked, tick four times a second so the countdown stays accurate, and unlock when the time is up.
  useEffect(() => {
    if (!lockedUntil) return undefined
    const timer = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= lockedUntil) {
        setLockedUntil(0)
        writeLock(0)
      }
    }, 250)
    return () => clearInterval(timer)
  }, [lockedUntil])

  const recordFailure = useCallback(() => {
    failures.current += 1
    if (failures.current < MAX_ATTEMPTS) return
    failures.current = 0
    const until = Date.now() + COOLDOWN_SECONDS * 1000
    setNow(Date.now())
    setLockedUntil(until)
    writeLock(until)
  }, [])

  const reset = useCallback(() => {
    failures.current = 0
    setLockedUntil(0)
    writeLock(0)
  }, [])

  const secondsLeft = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - now) / 1000)) : 0
  return { secondsLeft, locked: secondsLeft > 0, recordFailure, reset }
}
