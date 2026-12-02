// @vitest-environment jsdom
// Tests for the colour palettes (helpers/themePalette.js, helpers/colors.js): every palette, and awkward custom colours, keep their text
// readable (WCAG AA, 4.5:1) in both modes, and applying a palette writes / removes the CSS variables on <html>.
import { beforeEach, describe, expect, it } from 'vitest'
import { contrast, ensureContrast, luminance, normalizeHex } from './colors'
import { PALETTES, applyPalette, buildTokens, getPaletteState, previewTokens, readability, resetPalette, setCustom, setPalette } from './themePalette'

const AA = 4.5
const NASTY_BRANDS = ['#ffffff', '#000000', '#ffff00', '#00ffff', '#ff00ff', '#808080', '#0a0a0a', '#f5f5f5', '#39ff14']
const NASTY_BACKGROUNDS = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080', '#ffff00', '#123456']

describe('colour maths', () => {
  it('cleans hex input', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc')
    expect(normalizeHex('16A34A')).toBe('#16a34a')
    expect(normalizeHex('nope')).toBeNull()
  })

  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrast('#777777', '#777777')).toBe(1)
    expect(luminance('#ffffff')).toBeCloseTo(1, 2)
  })

  it('moves a colour until it passes', () => {
    const fixed = ensureContrast('#9ca3af', '#ffffff', 4.5, 'darker')
    expect(contrast(fixed, '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('palettes keep text readable', () => {
  for (const palette of PALETTES) {
    for (const mode of ['light', 'dark']) {
      it(`${palette.id} / ${mode}`, () => {
        const r = readability(mode, palette)
        expect(r.text).toBeGreaterThanOrEqual(7)
        expect(r.muted).toBeGreaterThanOrEqual(AA)
        expect(r.button).toBeGreaterThanOrEqual(AA)
        expect(r.link).toBeGreaterThanOrEqual(AA)
      })
    }
  }

  it('survives extreme custom colours in both modes', () => {
    for (const brand of NASTY_BRANDS) {
      for (const background of NASTY_BACKGROUNDS) {
        for (const mode of ['light', 'dark']) {
          const source = { brand, light: background, dark: background }
          const r = readability(mode, source)
          expect(r.text, `${brand} on ${background} ${mode}`).toBeGreaterThanOrEqual(7)
          expect(r.muted, `muted ${brand} on ${background} ${mode}`).toBeGreaterThanOrEqual(AA)
          expect(r.button, `button ${brand} on ${background} ${mode}`).toBeGreaterThanOrEqual(AA)
          expect(r.link, `link ${brand} on ${background} ${mode}`).toBeGreaterThanOrEqual(AA)
        }
      }
    }
  })

  it('keeps backgrounds light in light mode and dark in dark mode', () => {
    const light = buildTokens('light', { brand: '#4f46e5', background: '#000000' })
    const dark = buildTokens('dark', { brand: '#4f46e5', background: '#ffffff' })
    expect(luminance(light['--bg'])).toBeGreaterThan(0.7)
    expect(luminance(dark['--bg'])).toBeLessThan(0.1)
  })

  it('selected brand text stays readable on the soft brand background (light mode)', () => {
    for (const palette of PALETTES) {
      const tokens = previewTokens('light', palette)
      expect(contrast(tokens['--brandText'], tokens['--brandSoft'])).toBeGreaterThanOrEqual(AA)
    }
  })
})

describe('applying a palette', () => {
  beforeEach(() => {
    localStorage.clear()
    resetPalette()
    applyPalette('light')
  })

  it('writes variables for a palette and removes them for the default', () => {
    setPalette('indigo')
    applyPalette('light')
    expect(document.documentElement.style.getPropertyValue('--brandStrong')).toMatch(/^#/)
    expect(JSON.parse(localStorage.getItem('chatbot-ai-palette-vars'))).toHaveProperty('dark')
    resetPalette()
    applyPalette('light')
    expect(document.documentElement.style.getPropertyValue('--brandStrong')).toBe('')
    expect(localStorage.getItem('chatbot-ai-palette-vars')).toBeNull()
  })

  it('recomputes for the other mode', () => {
    setPalette('rosewood')
    applyPalette('light')
    const light = document.documentElement.style.getPropertyValue('--bg')
    applyPalette('dark')
    expect(document.documentElement.style.getPropertyValue('--bg')).not.toBe(light)
  })

  it('a custom colour starts from the palette that was showing', () => {
    setPalette('teal')
    setCustom({ brand: '#ff0000' })
    const state = getPaletteState()
    expect(state.id).toBe('custom')
    expect(state.custom.brand).toBe('#ff0000')
    expect(state.custom.light).toBe(PALETTES.find((p) => p.id === 'teal').light)
  })

  it('ignores an invalid colour', () => {
    setCustom({ brand: 'banana' })
    expect(getPaletteState().custom.brand).toMatch(/^#[0-9a-f]{6}$/)
  })
})
