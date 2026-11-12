// @vitest-environment jsdom
// Tests for the logo in layouts/AuthLayout.jsx: on the customer sign-in it goes back to the landing page; on the staff sign-in it is plain
// text and does nothing (no link). Run with `npm test`.
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { urls } from 'routes/url'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }), Trans: () => null }))
vi.mock('components/shared/ThemeToggle/ThemeToggle', () => ({ default: () => null }))
vi.mock('./ShowcasePanel', () => ({ default: () => null }))

const { default: AuthLayout } = await import('./AuthLayout')

let container
let root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const open = async (entry) => {
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: [entry] }, h(AuthLayout, null, h('p', null, 'page'))))
  })
  return container.querySelector('.logo')
}

describe('the logo on the sign-in pages', () => {
  test('on the customer sign-in it links to the landing page', async () => {
    const logo = await open(urls.customerLogin)
    expect(logo.tagName).toBe('A')
    expect(logo.getAttribute('href')).toBe(urls.home)
  })

  test.each([urls.staffLogin, urls.loginOptions])('on the staff sign-in (%s) it is not a link and does nothing', async (path) => {
    const logo = await open(path)
    expect(logo.tagName).not.toBe('A')
    expect(container.querySelector('a.logo')).toBeNull()
  })
})
