// Tests for the new-message alert rules (sound / desktop).
// Run with `npm test`.
import { describe, expect, test, vi } from 'vitest'
import { createMessageAlerts, isCustomerMessage, matchesScope, previewText, SOUND_GAP_MS } from './notificationSound'

describe('matchesScope', () => {
  test('mine = only my chats, mine-and-unassigned adds the queue, all = everything', () => {
    expect(matchesScope('mine', 'me')).toBe(true)
    expect(matchesScope('mine', null)).toBe(false)
    expect(matchesScope('mine', 'Rohan')).toBe(false)
    expect(matchesScope('mine-and-unassigned', 'me')).toBe(true)
    expect(matchesScope('mine-and-unassigned', null)).toBe(true)
    expect(matchesScope('mine-and-unassigned', 'Rohan')).toBe(false)
    expect(matchesScope('all', 'Rohan')).toBe(true)
  })
})

describe('isCustomerMessage / previewText', () => {
  test('only a public message from the customer counts', () => {
    expect(isCustomerMessage({ id: '1', sender: 'contact' })).toBe(true)
    expect(isCustomerMessage({ id: '1', sender: 'agent' })).toBe(false)
    expect(isCustomerMessage({ id: '1', sender: 'contact', isPrivate: true })).toBe(false)
    expect(isCustomerMessage(undefined)).toBe(false)
    expect(isCustomerMessage({ sender: 'contact' })).toBe(false)
  })

  test('previewText removes tags and cuts long text', () => {
    expect(previewText('<b>Hello</b>   <img src=x onerror=alert(1)> there')).toBe('Hello there')
    expect(previewText('x'.repeat(300)).length).toBe(100)
  })
})

describe('createMessageAlerts', () => {
  const prefs = { enabled: true, tone: 'bell', when: 'mine-and-unassigned' }
  const push = (id, extra = {}) => ({
    conversation: { id: 'c1', assignee: 'me' },
    message: { id, sender: 'contact' },
    prefs,
    viewing: false,
    hidden: false,
    now: 10_000,
    ...extra,
  })

  test('plays the chosen tone for a new customer message', () => {
    const play = vi.fn()
    const alerts = createMessageAlerts(play)
    expect(alerts.handle(push('m1'))).toEqual({ sound: true, desktop: false })
    expect(play).toHaveBeenCalledWith('bell')
  })

  test('stays silent for agent messages, notes, status-only updates and when sound is off', () => {
    const play = vi.fn()
    const alerts = createMessageAlerts(play)
    alerts.handle(push('a', { message: { id: 'a', sender: 'agent' } }))
    alerts.handle(push('b', { message: { id: 'b', sender: 'contact', isPrivate: true } }))
    alerts.handle(push('c', { message: undefined }))
    alerts.handle(push('d', { prefs: { ...prefs, enabled: false } }))
    expect(play).not.toHaveBeenCalled()
  })

  test('follows the "play for" choice', () => {
    const play = vi.fn()
    const alerts = createMessageAlerts(play)
    alerts.handle(push('m1', { prefs: { ...prefs, when: 'mine' }, conversation: { id: 'c', assignee: null } }))
    expect(play).not.toHaveBeenCalled()
    alerts.handle(push('m2', { prefs: { ...prefs, when: 'all' }, conversation: { id: 'c', assignee: 'Rohan' } }))
    expect(play).toHaveBeenCalledTimes(1)
  })

  test('is silent for the conversation that is open in the focused window', () => {
    const play = vi.fn()
    expect(createMessageAlerts(play).handle(push('m1', { viewing: true })).sound).toBe(false)
    expect(play).not.toHaveBeenCalled()
  })

  test('a burst plays once per gap, and the same message never plays twice', () => {
    const play = vi.fn()
    const alerts = createMessageAlerts(play)
    alerts.handle(push('m1', { now: 10_000 }))
    alerts.handle(push('m2', { now: 10_500 }))
    expect(play).toHaveBeenCalledTimes(1)
    alerts.handle(push('m3', { now: 10_000 + SOUND_GAP_MS }))
    expect(play).toHaveBeenCalledTimes(2)
    alerts.handle(push('m3', { now: 60_000 }))
    expect(play).toHaveBeenCalledTimes(2)
  })

  test('asks for a desktop notification only while the page is hidden', () => {
    const alerts = createMessageAlerts(vi.fn())
    expect(alerts.handle(push('m1', { hidden: true })).desktop).toBe(true)
    expect(alerts.handle(push('m2', { hidden: false, now: 99_000 })).desktop).toBe(false)
  })
})
