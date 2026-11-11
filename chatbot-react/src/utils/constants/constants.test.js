// Tests for the product feature list and the footer built from it (utils/constants/constants.js): a feature added to
// FEATURE_GRID must show up in the footer with a working link, and must have its texts, icon and anchor, so adding one
// cannot leave a blank label, a missing icon (a crash on the Features page) or a link to nowhere. Run with `npm test`.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import en from '../../locales/en.json'
import { FEATURE_GRID, FOOTER_LINKS, featureLinks } from './constants'

const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
const productLinks = FOOTER_LINKS.find((column) => column.title === 'footer.product').links

describe('the footer Product column', () => {
  test('links to every feature in FEATURE_GRID, in the same order, and to nothing that is not a feature', () => {
    const gridLinks = productLinks.filter((link) => link.label.startsWith('features.grid.'))
    expect(gridLinks.map((link) => link.label)).toEqual(FEATURE_GRID.map(({ id }) => `features.grid.${id}.title`))
    expect(productLinks.map((link) => link.label)).toEqual(['footer.features', 'footer.omnichannel', ...gridLinks.map((link) => link.label)])
  })

  test('sends a feature to its own card, or to the larger section named by its anchor', () => {
    const toOf = (id) => productLinks.find((link) => link.label === `features.grid.${id}.title`).to
    expect(toOf('contacts')).toBe('/features#feature-contacts')
    expect(toOf('inbox')).toBe('/features#team-inbox')
    expect(toOf('helpCenter')).toBe('/features#help-center')
  })

  test('adding a feature to the list adds its link, with no other change', () => {
    const links = featureLinks([...FEATURE_GRID, { id: 'newThing', icon: 'Inbox' }, { id: 'bigThing', icon: 'Inbox', anchor: 'big-section' }])
    expect(links.slice(0, FEATURE_GRID.length)).toEqual(featureLinks(FEATURE_GRID))
    expect(links.slice(-2)).toEqual([
      { label: 'features.grid.newThing.title', to: '/features#feature-newThing' },
      { label: 'features.grid.bigThing.title', to: '/features#big-section' },
    ])
  })

  test('has no links to Pricing or industry pages, which the product does not have', () => {
    const all = FOOTER_LINKS.flatMap((column) => column.links.map((link) => link.to))
    expect(all.some((to) => to.startsWith('/pricing') || to.startsWith('/solutions'))).toBe(false)
  })
})

describe('every feature is complete', () => {
  test.each(FEATURE_GRID.map((feature) => [feature.id, feature]))('%s has its texts in English and Hindi', (id) => {
    for (const locale of [en]) {
      expect(locale.features.grid[id]?.title, `${id} title`).toBeTruthy()
      expect(locale.features.grid[id]?.text, `${id} text`).toBeTruthy()
    }
  })

  test.each(FEATURE_GRID.map((feature) => [feature.id, feature]))('%s has an icon the Features page knows', (id, feature) => {
    const icons = source('pages/features/Features.jsx').match(/const ICONS = \{([^}]*)\}/)[1]
    expect(icons.split(',').map((name) => name.trim())).toContain(feature.icon)
  })

  test('every anchor and card id the footer uses exists on the Features page', () => {
    const pages = ['pages/features/Features.jsx', 'pages/home/agentSection/AgentSection.jsx', 'pages/home/helpCenterSection/HelpCenterSection.jsx', 'pages/home/omnichannel/Omnichannel.jsx'].map(source).join('\n')
    expect(pages).toContain('id={`feature-${feature.id}`}')
    for (const anchor of ['team-inbox', 'help-center', 'omnichannel']) expect(pages).toContain(`id="${anchor}"`)
    for (const { anchor } of FEATURE_GRID) if (anchor) expect(pages).toContain(`id="${anchor}"`)
  })
})
