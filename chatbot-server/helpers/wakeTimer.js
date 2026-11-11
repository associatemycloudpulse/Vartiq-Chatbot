// A timer that sleeps until the next job is due instead of polling the database every few seconds. `run()` does the
// work that is due and returns the time of the next job (a Date) or null when nothing is waiting; the timer then sleeps
// until exactly that time. `arm(when)` is called when a new job is created, so an earlier job is never missed.
// Used in: services/snoozeService.js (snoozed conversations) and services/campaignService.js (scheduled ad sets).

// setTimeout cannot wait longer than this (about 24.8 days); longer waits wake early and arm again.
const MAX_DELAY_MS = 2 ** 31 - 1

/**
 * Creates a wake timer for `run`. Returns { arm(when), stop() }. Only one timeout exists at a time: arming a later time
 * than the one already waiting changes nothing, an earlier time replaces it. An error in `run` is logged under `label`
 * and the timer stays idle until the next `arm`. The timeout does not keep the process alive on shutdown.
 * Used in: services/snoozeService.js, services/campaignService.js.
 */
export function createWakeTimer(run, label) {
  let timer = null
  let dueAt = null

  const stop = () => {
    clearTimeout(timer)
    timer = null
    dueAt = null
  }

  const arm = (when) => {
    const at = new Date(when).getTime()
    if (Number.isNaN(at)) return
    if (timer && dueAt <= at) return
    stop()
    dueAt = at
    timer = setTimeout(async () => {
      timer = null
      dueAt = null
      try {
        const next = await run()
        if (next) arm(next)
      } catch (err) {
        console.error(`[${label}] ${err.message}`)
      }
    }, Math.min(Math.max(at - Date.now(), 0), MAX_DELAY_MS))
    timer.unref()
  }

  return { arm, stop }
}
