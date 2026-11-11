// Tests for the live team presence slice and the auth slice's availability update. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import authReducer, { authInitialState, logout } from 'store/slices/authSlice'
import reducer, { setTeamPresence, teamPresenceInitialState } from 'store/slices/teamPresenceSlice'
import rootReducer from 'store/rootReducer'
import { updateAvailability } from 'store/thunks/authThunk'

const snapshot = (...members) => setTeamPresence({ members })

describe('team presence', () => {
  test('starts empty, so a badge shows a dash until the first push', () => {
    expect(reducer(undefined, { type: '@@init' })).toEqual(teamPresenceInitialState)
  })

  test('a push replaces the whole team: someone missing from it is gone', () => {
    const first = reducer(
      undefined,
      snapshot({ id: 'a', availability: 'online', presence: 'online' }, { id: 'b', availability: 'busy', presence: 'busy' }),
    )
    expect(first.byId.b).toEqual({ availability: 'busy', presence: 'busy' })
    const second = reducer(first, snapshot({ id: 'a', availability: 'online', presence: 'offline' }))
    expect(second.byId).toEqual({ a: { availability: 'online', presence: 'offline' } })
  })

  test('an agent who chose busy but closed the inbox is offline to the team, and keeps the choice', () => {
    const state = reducer(undefined, snapshot({ id: 'a', availability: 'busy', presence: 'offline' }))
    expect(state.byId.a).toEqual({ availability: 'busy', presence: 'offline' })
  })

  test("each entry keeps the agent's open conversations and their limit, for the assign menu and the team cards", () => {
    const state = reducer(undefined, snapshot({ id: 'a', availability: 'online', presence: 'busy', open: 3, limit: 5 }))
    expect(state.byId.a).toEqual({ availability: 'online', presence: 'busy', open: 3, limit: 5 })
  })

  test('a push without members is ignored safely', () => {
    expect(reducer(undefined, setTeamPresence(undefined)).byId).toEqual({})
  })

  test('logging out clears it with the rest of the state', () => {
    const filled = rootReducer(undefined, snapshot({ id: 'a', availability: 'online', presence: 'online' }))
    expect(rootReducer(filled, logout()).teamPresence).toEqual(teamPresenceInitialState)
  })
})

describe('own availability', () => {
  test('the saved user replaces the old one, so the switch shows the new choice', () => {
    const signedIn = { ...authInitialState, user: { id: 'a', name: 'Rahul', availability: 'online' }, signedIn: true }
    const next = authReducer(signedIn, updateAvailability.fulfilled({ id: 'a', name: 'Rahul', availability: 'busy' }, 'r1', 'busy'))
    expect(next.user.availability).toBe('busy')
    expect(next.signedIn).toBe(true)
  })
})
