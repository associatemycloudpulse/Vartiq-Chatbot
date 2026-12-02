// Tests for the words and ticks under an agent's reply (pages/admin/inbox/deliveryState.js). Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { deliveryState } from './deliveryState'

describe('deliveryState', () => {
  test('a reply being sent has no ticks yet', () => {
    expect(deliveryState('pending')).toEqual({ label: 'Sending…', ticks: 0, seen: false })
  })

  test('sent shows one tick, delivered two, read two in the "seen" colour', () => {
    expect(deliveryState('sent')).toMatchObject({ label: 'Sent', ticks: 1, seen: false })
    expect(deliveryState('delivered')).toMatchObject({ label: 'Delivered', ticks: 2, seen: false })
    expect(deliveryState('read')).toMatchObject({ label: 'Read', ticks: 2, seen: true })
  })

  test('an unknown state falls back to sent instead of showing nothing', () => {
    expect(deliveryState('mystery')).toMatchObject({ label: 'Sent', ticks: 1 })
    expect(deliveryState(undefined)).toMatchObject({ label: 'Sent', ticks: 1 })
  })
})
