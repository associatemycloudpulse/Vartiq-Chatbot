// Colour maths for the theme palettes: hex <-> RGB / HSL, mixing, WCAG contrast, and a helper that nudges a colour until its text
// contrast is high enough. Pure functions, no DOM. Imported by: helpers/themePalette.js.

/** Keeps `n` between `min` and `max`. */
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))

/**
 * Returns `#rrggbb` (lower case) for "#abc", "#aabbcc" or the same without the "#"; null for anything else.
 * Used in: this file and helpers/themePalette.js (cleaning what the colour inputs send).
 */
export const normalizeHex = (value) => {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? '').trim())
  if (!match) return null
  const digits = match[1].toLowerCase()
  return `#${digits.length === 3 ? [...digits].map((c) => c + c).join('') : digits}`
}

/** [r, g, b] (0-255) of a hex colour. */
export const hexToRgb = (hex) => {
  const digits = normalizeHex(hex).slice(1)
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16))
}

/** "#rrggbb" of an [r, g, b] array (values are rounded and kept in range). */
export const rgbToHex = (rgb) => `#${rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`

/** [h (0-360), s (0-1), l (0-1)] of an [r, g, b] array. */
export const rgbToHsl = ([r, g, b]) => {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255]
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h * 60, s, l]
}

/** [r, g, b] (0-255) of h (0-360), s (0-1), l (0-1). */
export const hslToRgb = (h, s, l) => {
  const hue = (((h % 360) + 360) % 360) / 360
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (t) => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255]
}

/** "#rrggbb" of an h / s / l colour. */
export const hsl = (h, s, l) => rgbToHex(hslToRgb(h, s, l))

/** The hue (0-360) of a hex colour. */
export const hueOf = (hex) => rgbToHsl(hexToRgb(hex))[0]

/** Colour `t` (0-1) of the way from hex `a` to hex `b`. */
export const mix = (a, b, t) => {
  const [ra, rb] = [hexToRgb(a), hexToRgb(b)]
  return rgbToHex(ra.map((v, i) => v + (rb[i] - v) * t))
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two hex colours, 1 to 21 (4.5 = AA for normal text, 7 = AAA). */
export const contrast = (a, b) => {
  const [la, lb] = [luminance(a), luminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/**
 * Moves `fg` darker or lighter (same hue and saturation) until its contrast against every colour in `backgrounds` is at least `min`.
 * Returns the first colour that passes (or black / white when none does). `direction` is 'darker' or 'lighter'.
 * Used in: helpers/themePalette.js (every text colour and the brand colours).
 */
export const ensureContrast = (fg, backgrounds, min, direction) => {
  const list = [].concat(backgrounds)
  const [h, s, l0] = rgbToHsl(hexToRgb(fg))
  let l = l0
  let colour = normalizeHex(fg)
  for (let i = 0; i < 100; i += 1) {
    if (list.every((bg) => contrast(colour, bg) >= min)) return colour
    l = clamp(l + (direction === 'darker' ? -0.01 : 0.01), 0, 1)
    colour = hsl(h, s, l)
  }
  return colour
}
