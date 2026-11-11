// Tests for pages/admin/activityLog/auditFormat.js. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { actionKey, categoryOf, metaParts, shortId } from './auditFormat'

describe('actionKey and categoryOf', () => {
  test('turn an action name into its translation key and its group', () => {
    expect(actionKey('agent.deleted')).toBe('audit.actions.agent_deleted')
    expect(actionKey('demo_request.duplicate_ignored')).toBe('audit.actions.demo_request_duplicate_ignored')
    expect(categoryOf('conversation.auto_reassigned')).toBe('conversation')
    expect(categoryOf('demo_account.login')).toBe('demo_account')
  })
})

describe('shortId', () => {
  test('shortens an id and leaves other text alone', () => {
    expect(shortId('665f1c2e9b1d4a0012ab34cd')).toBe('…ab34cd')
    expect(shortId('no_reply')).toBe('no_reply')
    expect(shortId(null)).toBe(null)
    expect(shortId(5)).toBe(5)
  })
})

describe('metaParts', () => {
  test('lists the facts, shortening ids inside lists too', () => {
    expect(metaParts({ from: '665f1c2e9b1d4a0012ab34cd', to: null, reason: 'no_reply', fields: ['name', 'email'], passwordSetByAdmin: true })).toEqual([
      { key: 'from', value: '…ab34cd' },
      { key: 'to', value: null },
      { key: 'reason', value: 'no_reply' },
      { key: 'fields', value: ['name', 'email'] },
      { key: 'passwordSetByAdmin', value: true },
    ])
  })

  test('has nothing to list without facts', () => {
    expect(metaParts(undefined)).toEqual([])
    expect(metaParts(null)).toEqual([])
    expect(metaParts({})).toEqual([])
  })
})
