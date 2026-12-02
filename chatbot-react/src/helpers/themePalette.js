// Colour palettes for the whole app (marketing site, auth pages and dashboard). A palette is a brand colour plus a light and a dark
// background; from those three colours every design token (surfaces, text, borders, brand fills) is worked out for the current
// light / dark mode, and each text colour is nudged until it passes WCAG AA contrast on the surfaces it sits on, so text stays readable
// whatever colours the admin picks. The result is written as inline CSS variables on <html> (they override assets/css/style.css).
// The default palette ("emerald") writes nothing: the stylesheet's own colours apply.
// Imported by: helpers/theme.js (applies it with every light / dark change) and components/admin/ThemePanel.jsx (the picker).
import { PALETTE_KEY, PALETTE_VARS_KEY } from 'utils/constants/constants'
import { contrast, ensureContrast, hexToRgb, hsl, hueOf, luminance, mix, normalizeHex } from './colors'

/**
 * The ready-made palettes. `brand` is the accent colour, `light` and `dark` the page backgrounds of the two modes.
 * The first one has no colours: it is the stylesheet's default look. The wording of each name is `theme.palettes.<id>` in locales/en.json.
 * Used in: this file and components/admin/ThemePanel.jsx.
 */
export const PALETTES = [
  { id: 'emerald', brand: '#16a34a', light: '#f8fafc', dark: '#111827', isDefault: true },
  { id: 'indigo', brand: '#4f46e5', light: '#f8f9fe', dark: '#0f1226' },
  { id: 'sapphire', brand: '#2563eb', light: '#f6f9ff', dark: '#0b1426' },
  { id: 'amethyst', brand: '#7c3aed', light: '#faf8ff', dark: '#140f24' },
  { id: 'rosewood', brand: '#e11d48', light: '#fff8f9', dark: '#1c0f14' },
  { id: 'champagne', brand: '#d97706', light: '#fdfbf6', dark: '#17130a' },
  { id: 'teal', brand: '#0d9488', light: '#f5fbfa', dark: '#0a1a1a' },
  { id: 'graphite', brand: '#475569', light: '#f6f7f9', dark: '#0f1115' },
]

// Where "Custom" starts when nothing was picked before. Used in: this file (setCustom).
const DEFAULT_CUSTOM = { brand: '#0d9488', light: '#f5fbfa', dark: '#0a1a1a' }

// A light background must be at least this bright, a dark one at most this bright (relative luminance), so the light / dark
// text and the status colours of the stylesheet always have enough contrast whatever is picked. Used in: lightBackground, darkBackground.
const MIN_LIGHT_LUMINANCE = 0.8
const MAX_DARK_LUMINANCE = 0.045

/** The picked light background, pushed towards white until it is bright enough for dark text. */
const lightBackground = (hex) => {
  let colour = hex
  for (let i = 0; i < 40 && luminance(colour) < MIN_LIGHT_LUMINANCE; i += 1) colour = mix(colour, '#ffffff', 0.1)
  return colour
}

/** The picked dark background, pushed towards black until it is dark enough for light text. */
const darkBackground = (hex) => {
  let colour = hex
  for (let i = 0; i < 40 && luminance(colour) > MAX_DARK_LUMINANCE; i += 1) colour = mix(colour, '#000000', 0.1)
  return colour
}

// "r g b" of a hex colour, the form the stylesheet's --brandRgb / --bgRgb / --cardRgb variables use.
const rgbTriplet = (hex) => hexToRgb(hex).join(' ')

/**
 * Every colour token for one mode ('light' or 'dark') from a brand colour and the background of that mode.
 * Returns an object of CSS variable name -> value. Text colours are adjusted until they reach WCAG AA (4.5:1) or better.
 * Used in: this file (applyPalette, previewTokens).
 */
export const buildTokens = (mode, { brand: rawBrand, background }) => {
  const brandIn = normalizeHex(rawBrand) ?? DEFAULT_CUSTOM.brand
  const hue = hueOf(brandIn)

  if (mode === 'light') {
    const bg = lightBackground(normalizeHex(background) ?? '#f8fafc')
    const card = mix(bg, '#ffffff', 0.8)
    const surface = mix(bg, '#000000', 0.035)
    const ink = hsl(hue, 0.35, 0.1)
    const brandSoft = mix(card, brandIn, 0.14)
    const brandStrong = ensureContrast(brandIn, '#ffffff', 4.6, 'darker')
    const brandText = ensureContrast(brandIn, [bg, card, surface, brandSoft], 4.6, 'darker')
    const brand = ensureContrast(brandIn, [card], 3.2, 'darker')
    return {
      '--bg': bg,
      '--bgRgb': rgbTriplet(bg),
      '--white': card,
      '--cardRgb': rgbTriplet(card),
      '--surface': surface,
      '--surface2': surface,
      '--ink': ink,
      '--ink2': ensureContrast(hsl(hue, 0.22, 0.26), [bg, card, surface], 9, 'darker'),
      '--muted': ensureContrast(hsl(hue, 0.14, 0.4), [bg, card, surface], 4.8, 'darker'),
      '--muted2': ensureContrast(hsl(hue, 0.1, 0.6), [card], 3.2, 'darker'),
      '--line': mix(bg, ink, 0.12),
      '--line2': mix(bg, ink, 0.055),
      '--lineStrong': mix(bg, ink, 0.22),
      '--brand': brand,
      '--brandRgb': rgbTriplet(brand),
      '--brandStrong': brandStrong,
      '--brandDark': mix(brandStrong, '#000000', 0.12),
      '--brandLight': mix(brandIn, '#ffffff', 0.25),
      '--brandText': brandText,
      '--brandSoft': brandSoft,
      '--brandSofter': mix(card, brandIn, 0.07),
      '--brandLine': mix(card, brandIn, 0.35),
      '--onBrand': '#ffffff',
      '--onAccent': '#ffffff',
      '--gradNight': hsl(hue, 0.4, 0.09),
    }
  }

  const bg = darkBackground(normalizeHex(background) ?? '#111827')
  const card = mix(bg, '#ffffff', 0.06)
  const surface = mix(bg, '#ffffff', 0.11)
  const softBase = mix(card, brandIn, 0.16)
  const bright = ensureContrast(brandIn, [bg, card, surface, softBase], 4.6, 'lighter')
  const dark = '#0b1020'
  const onBrand = contrast(dark, bright) >= contrast('#ffffff', bright) ? dark : '#ffffff'
  const [r, g, b] = hexToRgb(bright)
  return {
    '--bg': bg,
    '--bgRgb': rgbTriplet(bg),
    '--white': card,
    '--cardRgb': rgbTriplet(card),
    '--surface': surface,
    '--surface2': surface,
    '--ink': hsl(hue, 0.2, 0.97),
    '--ink2': ensureContrast(hsl(hue, 0.12, 0.82), [bg, card, surface], 10, 'lighter'),
    '--muted': ensureContrast(hsl(hue, 0.1, 0.68), [bg, card, surface], 4.8, 'lighter'),
    '--muted2': ensureContrast(hsl(hue, 0.08, 0.52), [card], 3.2, 'lighter'),
    '--line': mix(bg, '#ffffff', 0.14),
    '--line2': mix(bg, '#ffffff', 0.09),
    '--lineStrong': mix(bg, '#ffffff', 0.22),
    '--brand': bright,
    '--brandRgb': rgbTriplet(bright),
    '--brandStrong': bright,
    '--brandDark': mix(bright, '#ffffff', 0.2),
    '--brandLight': mix(bright, '#ffffff', 0.3),
    '--brandText': bright,
    '--brandSoft': `rgb(${r} ${g} ${b} / 0.16)`,
    '--brandSofter': `rgb(${r} ${g} ${b} / 0.08)`,
    '--brandLine': `rgb(${r} ${g} ${b} / 0.35)`,
    '--onBrand': onBrand,
    '--onAccent': onBrand,
    '--gradNight': hsl(hue, 0.4, 0.07),
  }
}

/**
 * The tokens a palette would use in one mode, for the small previews in the picker. `source` is { brand, light, dark }.
 * Used in: components/admin/ThemePanel.jsx.
 */
export const previewTokens = (mode, source) => buildTokens(mode, { brand: source.brand, background: mode === 'dark' ? source.dark : source.light })

/**
 * The contrast ratios the picker shows for a palette in one mode: normal text on the page, muted text on a card, the text on a
 * brand button, and brand-coloured text on a card. 4.5 is the WCAG AA minimum for text.
 * Used in: components/admin/ThemePanel.jsx.
 */
export const readability = (mode, source) => {
  const tokens = previewTokens(mode, source)
  return {
    text: contrast(tokens['--ink'], tokens['--bg']),
    muted: contrast(tokens['--muted'], tokens['--white']),
    button: contrast(tokens['--onBrand'], tokens['--brandStrong']),
    link: contrast(tokens['--brandText'], tokens['--white']),
  }
}

// ---------- The chosen palette: saved in the browser, shared with every subscriber ----------

// The palette store. `id` is a PALETTES id or 'custom'; `custom` holds the admin's own colours. Used in: this file.
const listeners = new Set()
let applied = []

const cleanSource = (value) => ({
  brand: normalizeHex(value?.brand) ?? DEFAULT_CUSTOM.brand,
  light: normalizeHex(value?.light) ?? DEFAULT_CUSTOM.light,
  dark: normalizeHex(value?.dark) ?? DEFAULT_CUSTOM.dark,
})

const load = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(PALETTE_KEY) ?? 'null')
    const known = saved?.id === 'custom' || PALETTES.some((palette) => palette.id === saved?.id)
    if (known) return { id: saved.id, custom: cleanSource(saved.custom) }
  } catch {
    // Unreadable or blocked storage: fall through to the default palette.
  }
  return { id: PALETTES[0].id, custom: cleanSource(null) }
}

let state = load()

/** The saved choice { id, custom }; the same object until it changes (safe for useSyncExternalStore). */
export const getPaletteState = () => state

/** The { brand, light, dark } colours of the chosen palette (the stylesheet's own colours for the default one). */
export const getPaletteSource = (current = state) => (current.id === 'custom' ? current.custom : PALETTES.find((palette) => palette.id === current.id))

/** Registers a callback for palette changes; returns the unsubscribe function. */
export const subscribePalette = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const commit = (next) => {
  state = next
  try {
    localStorage.setItem(PALETTE_KEY, JSON.stringify(next))
  } catch {
    // Storage can be blocked (private window); the palette still applies for this visit.
  }
  listeners.forEach((listener) => listener())
}

/** Chooses a ready-made palette by id. */
export const setPalette = (id) => {
  if (PALETTES.some((palette) => palette.id === id)) commit({ ...state, id })
}

/**
 * Changes one or more of the custom colours ({ brand, light, dark }) and switches to "Custom". The first change starts from the
 * palette that was showing, so picking one colour does not reset the others.
 */
export const setCustom = (patch) => {
  const base = state.id === 'custom' ? state.custom : cleanSource(getPaletteSource() ?? DEFAULT_CUSTOM)
  commit({ id: 'custom', custom: cleanSource({ ...base, ...patch }) })
}

/** Goes back to the default look. */
export const resetPalette = () => commit({ id: PALETTES[0].id, custom: state.custom })

/**
 * Writes the chosen palette's tokens for `mode` onto <html> (replacing the previous ones), and keeps a copy of both modes in
 * localStorage so index.html can apply them before the first paint. The default palette removes everything it wrote.
 * Used in: helpers/theme.js (on start, on every light / dark change and every palette change).
 */
export function applyPalette(mode) {
  const root = document.documentElement
  applied.forEach((name) => root.style.removeProperty(name))
  applied = []
  const source = getPaletteSource()
  try {
    if (!source || source.isDefault) localStorage.removeItem(PALETTE_VARS_KEY)
    else {
      const both = { light: previewTokens('light', source), dark: previewTokens('dark', source) }
      localStorage.setItem(PALETTE_VARS_KEY, JSON.stringify({ ...both, meta: { light: both.light['--bg'], dark: both.dark['--bg'] } }))
    }
  } catch {
    // Storage can be blocked; the palette still applies for this visit.
  }
  if (!source || source.isDefault) return
  const tokens = previewTokens(mode, source)
  Object.entries(tokens).forEach(([name, value]) => root.style.setProperty(name, value))
  applied = Object.keys(tokens)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tokens['--bg'])
}
