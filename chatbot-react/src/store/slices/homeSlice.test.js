// Tests for the website chat widget state: a refresh after the live connection came back must never wipe the chat on screen when it
// only failed for a network reason, must keep messages that were typed but not confirmed yet, and must still start over when the
// chat no longer exists. Run with `npm test`.
import { describe, expect, test } from 'vitest'
import homeReducer, { endWidgetChat } from 'store/slices/homeSlice'
import { loadWidgetChat, sendWidgetMessage } from 'store/thunks/homeThunk'

const run = (initial, actions) => actions.reduce((state, action) => homeReducer(state, action), initial)
const init = () => homeReducer(undefined, { type: '@@init' })

const message = (id, extra = {}) => ({ id, sender: 'agent', text: `text ${id}`, createdAt: 1, ...extra })
const chat = (messages) => ({ id: 'c1', status: 'open', contactName: 'Asha', canRate: false, messages })

// A widget that already shows a chat with the given messages.
const withChat = (messages) =>
  run(init(), [loadWidgetChat.pending('r0', undefined), loadWidgetChat.fulfilled(chat(messages), 'r0', undefined)])

describe('refreshing the chat after a reconnect', () => {
  test('a refresh that brings new messages adds them', () => {
    const state = run(withChat([message('m1')]), [
      loadWidgetChat.pending('r1', undefined),
      loadWidgetChat.fulfilled(chat([message('m1'), message('m2')]), 'r1', undefined),
    ])
    expect(state.widget.messages.map((item) => item.id)).toEqual(['m1', 'm2'])
    expect(state.widget.status).toBe('ready')
  })

  test('a refresh that failed for a network reason ("stale") keeps the chat and its messages on screen', () => {
    const before = withChat([message('m1'), message('m2')])
    const state = run(before, [loadWidgetChat.pending('r1', undefined), loadWidgetChat.fulfilled({ stale: true }, 'r1', undefined)])
    expect(state.widget.conversation).toEqual(before.widget.conversation)
    expect(state.widget.messages).toEqual(before.widget.messages)
    expect(state.widget.status).toBe('ready')
  })

  test('messages typed here and not confirmed yet (sending, or not sent) survive a refresh', () => {
    let state = withChat([message('m1')])
    state = run(state, [sendWidgetMessage.pending('req-sending', 'still sending')])
    state = run(state, [sendWidgetMessage.pending('req-failed', 'will fail'), sendWidgetMessage.rejected(null, 'req-failed', 'will fail')])
    state = run(state, [loadWidgetChat.pending('r1', undefined), loadWidgetChat.fulfilled(chat([message('m1'), message('m2')]), 'r1', undefined)])
    const ids = state.widget.messages.map((item) => item.id)
    expect(ids).toEqual(['m1', 'm2', 'req-sending', 'req-failed'])
    expect(state.widget.messages.find((item) => item.id === 'req-failed').failed).toBe(true)
  })

  test('a message the server already has is not shown twice', () => {
    let state = withChat([message('m1')])
    state = run(state, [sendWidgetMessage.pending('req-1', 'hello')])
    // the refresh already carries the saved copy of that message (under the server's id)
    state = run(state, [loadWidgetChat.pending('r1', undefined), loadWidgetChat.fulfilled(chat([message('m1'), message('srv-9', { sender: 'contact', text: 'hello' })]), 'r1', undefined)])
    // then the send call answers: the pending copy is replaced by the saved one, which is not added again
    state = run(state, [sendWidgetMessage.fulfilled({ message: message('srv-9', { sender: 'contact', text: 'hello' }), status: 'open' }, 'req-1', 'hello')])
    expect(state.widget.messages.filter((item) => item.text === 'hello')).toHaveLength(1)
  })

  test('a chat that no longer exists (the thunk rejects) starts over with the pre-chat form', () => {
    const state = run(withChat([message('m1')]), [loadWidgetChat.pending('r1', undefined), loadWidgetChat.rejected(null, 'r1', undefined, 'Not found')])
    expect(state.widget.conversation).toBeNull()
    expect(state.widget.messages).toEqual([])
    expect(state.widget.status).toBe('ready')
  })

  test('ending a chat still clears it', () => {
    expect(run(withChat([message('m1')]), [endWidgetChat()]).widget.conversation).toBeNull()
  })
})
