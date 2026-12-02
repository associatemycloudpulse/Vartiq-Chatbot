// @vitest-environment jsdom
// Tests for pages/auth/signIn/SignIn.jsx: the one staff form has no role toggle, and after a sign-in it opens the start page of the role
// the server returned (agent inbox for an agent, admin dashboard for an admin), or the admin page a guest was sent from. Run with `npm test`.
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { configureStore } from '@reduxjs/toolkit'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { urls } from 'routes/url'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }))
vi.mock('utils/toastMessage', () => ({ successToast: vi.fn() }))
vi.mock('store/slices/authSlice', () => ({ sessionStarted: (user) => ({ type: 'auth/sessionStarted', payload: user }) }))
// The form is tested on its own; here it signs in the account the test chose, as the server would have answered.
let account
vi.mock('./LoginForm', () => ({
  default: ({ role, onSignedIn }) => h('button', { type: 'button', 'data-role': role, onClick: () => onSignedIn(account) }, 'submit'),
}))

const { default: SignIn } = await import('./SignIn')

const Where = () => h('p', { 'data-testid': 'where' }, useLocation().pathname)
const store = () => configureStore({ reducer: (state = {}) => state })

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

// Shows the sign-in at /dashboard (state.from as the guard sets it), signs in, and reports the page it ends on.
async function signInAs(user, from) {
  account = { id: 'u1', name: 'Ravi Kumar', email: 'ravi@example.com', ...user }
  await act(async () => {
    root.render(
      h(
        Provider,
        { store: store() },
        h(
          MemoryRouter,
          { initialEntries: [{ pathname: urls.loginOptions, state: from ? { from } : undefined }] },
          h(Routes, null, h(Route, { path: urls.loginOptions, element: h(SignIn) }), h(Route, { path: '*', element: h(Where) })),
        ),
      ),
    )
  })
  await act(async () => container.querySelector('button').click())
  return container.querySelector('[data-testid="where"]')?.textContent
}

describe('the staff sign-in page', () => {
  test('shows one heading and the staff form, with no Admin / Agent toggle', async () => {
    await act(async () => {
      root.render(h(Provider, { store: store() }, h(MemoryRouter, null, h(SignIn))))
    })
    expect(container.querySelectorAll('h1')).toHaveLength(1)
    expect(container.querySelector('[role="radiogroup"]')).toBeNull()
    expect(container.querySelector('input[type="radio"]')).toBeNull()
    expect(container.querySelector('button').dataset.role).toBe('staff')
  })

  test('an agent lands on the agent inbox', async () => {
    expect(await signInAs({ role: 'agent' })).toBe(urls.agentInbox)
  })

  test('an admin lands on the admin dashboard', async () => {
    expect(await signInAs({ role: 'admin' })).toBe(urls.dashboard)
  })

  test('an admin who was sent here from /dashboard/admin/reports goes back to that page', async () => {
    expect(await signInAs({ role: 'admin' }, '/dashboard/admin/reports')).toBe('/dashboard/admin/reports')
  })

  test('an agent who was sent here from an admin page still opens the inbox', async () => {
    expect(await signInAs({ role: 'agent' }, '/dashboard/admin/reports')).toBe(urls.agentInbox)
  })

  test('a "from" outside the admin area is ignored', async () => {
    expect(await signInAs({ role: 'admin' }, '/features')).toBe(urls.dashboard)
  })

  test('an outside address in "from" is ignored too', async () => {
    expect(await signInAs({ role: 'admin' }, 'https://evil.example/dashboard/admin/x')).toBe(urls.dashboard)
  })
})
