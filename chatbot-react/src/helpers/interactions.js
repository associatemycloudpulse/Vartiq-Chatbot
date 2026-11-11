// Global UI micro-interactions done with plain DOM listeners: button ripple effect and fade-in "reveal" on scroll.
// Imported by: main.jsx (calls initInteractions once at startup).

// CSS selector of elements that get the click ripple. Used in: this file (handleRipple).
const RIPPLE_TARGETS = '.btn, .icon-btn'
// CSS selector of marketing-page elements that fade in when scrolled into view. Used in: this file (setupReveal scan).
const REVEAL_TARGETS = [
  '.site-main .section-heading',
  '.site-main .feature-card',
  '.site-main .split > *',
  '.site-main .card',
  '.site-main [data-reveal]',
].join(',')

/**
 * True when the user's OS asks for reduced motion (then animations are skipped).
 * Used in: this file (handleRipple, setupReveal).
 */
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * On pointer down over a button, stores the click position in CSS vars (--rx/--ry) and restarts the "is-rippling" animation.
 * Used in: this file (document 'pointerdown' listener added in initInteractions).
 */
function handleRipple(event) {
  const target = event.target.closest?.(RIPPLE_TARGETS)
  if (!target || target.disabled || reducedMotion()) return
  const rect = target.getBoundingClientRect()
  target.style.setProperty('--rx', `${event.clientX - rect.left}px`)
  target.style.setProperty('--ry', `${event.clientY - rect.top}px`)
  target.classList.remove('is-rippling')
  // Force a reflow so the animation restarts on rapid clicks.
  void target.offsetWidth
  target.classList.add('is-rippling')
}

/**
 * Removes the "is-rippling" class when the ripple CSS animation ends.
 * Used in: this file (document 'animationend' listener added in initInteractions).
 */
function handleRippleEnd(event) {
  if (event.animationName === 'ripple') event.target.classList.remove('is-rippling')
}

/**
 * Adds the "reveal" class to REVEAL_TARGETS and an IntersectionObserver that adds "is-visible" when they scroll into view.
 * A MutationObserver rescans #root so elements on newly rendered pages are picked up too.
 * Used in: this file (initInteractions).
 */
function setupReveal() {
  if (!('IntersectionObserver' in window) || reducedMotion()) return

  // Shows each element once it enters the viewport, then stops watching it.
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        entry.target.classList.add('is-visible')
        observer.unobserve(entry.target)
      })
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  )

  // Finds reveal targets not yet set up, marks them "reveal" and starts observing them. Used in: setupReveal (initial run + queueScan).
  const scan = () => {
    document.querySelectorAll(REVEAL_TARGETS).forEach((element) => {
      if (element.classList.contains('reveal')) return
      element.classList.add('reveal')
      observer.observe(element)
    })
  }

  // Runs scan at most once per animation frame when the DOM changes. Used in: setupReveal (MutationObserver callback).
  let queued = false
  const queueScan = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      scan()
    })
  }

  scan()
  new MutationObserver(queueScan).observe(document.getElementById('root'), { childList: true, subtree: true })
}

/**
 * Turns on the ripple listeners and scroll reveal for the whole app.
 * Used in: main.jsx (called once before rendering).
 */
export function initInteractions() {
  document.addEventListener('pointerdown', handleRipple, { passive: true })
  document.addEventListener('animationend', handleRippleEnd)
  setupReveal()
}
