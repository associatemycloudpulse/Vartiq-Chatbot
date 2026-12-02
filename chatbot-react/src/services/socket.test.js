// @vitest-environment jsdom
// Tests for the live connection state and the quick reconnect in services/socket.js, with a fake Socket.IO client: the state follows connect /
// drop / no network, coming back online or showing the tab again reconnects at once (not more often than every few seconds), and a socket that
// was closed on purpose is never revived. Run with `npm test`.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// A tiny stand-in for a Socket.IO client socket: it records connect / disconnect calls and lets a test fire its events.
function makeSocket() {
  const handlers = {}
  const managerHandlers = {}
  const socket = {
    connected: false,
    // Socket.IO's own flag: false once the server refused the handshake (no automatic retry then).
    active: true,
    auth: {},
    connectCalls: 0,
    disconnectCalls: 0,
    on: (event, handler) => ((handlers[event] ??= []).push(handler), socket),
    off: () => socket,
    fire: (event, ...args) => (handlers[event] ?? []).forEach((handler) => handler(...args)),
    connect: () => {
      socket.connectCalls += 1
      return socket
    },
    disconnect: () => {
      socket.disconnectCalls += 1
      const was = socket.connected
      socket.connected = false
      socket.fire('disconnect', 'io client disconnect')
      return was
    },
    io: { on: (event, handler) => (managerHandlers[event] ??= []).push(handler), fireManager: (event) => (managerHandlers[event] ?? []).forEach((handler) => handler()) },
  }
  return socket
}

vi.mock('socket.io-client', () => ({ io: vi.fn(() => makeSocket()) }))
let renewedListeners = []
const refreshSession = vi.fn()
vi.mock('./tokenRefresh', () => ({
  onSessionRenewed: (callback) => renewedListeners.push(callback),
  refreshSession: (...args) => refreshSession(...args),
}))
vi.mock('./errorHandler', () => ({ SESSION_EXPIRED_EVENT: 'session-expired' }))

let socketModule
const setOnline = (value) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(async () => {
  renewedListeners = []
  refreshSession.mockReset()
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
  setOnline(true)
  socketModule = await import('./socket')
})
afterEach(() => {
  vi.useRealTimers()
})

describe('connection state', () => {
  test('is idle until a socket is wanted, then connecting, then connected', () => {
    expect(socketModule.getConnection('agent')).toBe('idle')
    const socket = socketModule.connectAgentSocket(true)
    expect(socketModule.getConnection('agent')).toBe('connecting')
    socket.connected = true
    socket.fire('connect')
    expect(socketModule.getConnection('agent')).toBe('connected')
  })

  test('a drop shows reconnecting, a failed attempt keeps it, and no network shows offline', () => {
    const socket = socketModule.connectAgentSocket(true)
    socket.connected = true
    socket.fire('connect')
    socket.connected = false
    socket.fire('disconnect', 'transport close')
    expect(socketModule.getConnection('agent')).toBe('reconnecting')
    socket.fire('connect_error', new Error('xhr poll error'))
    expect(socketModule.getConnection('agent')).toBe('reconnecting')
    setOnline(false)
    socket.fire('connect_error', new Error('xhr poll error'))
    expect(socketModule.getConnection('agent')).toBe('offline')
  })

  test('listeners hear about each change, and the visitor socket has its own state', () => {
    const seen = []
    const stop = socketModule.subscribeConnection(() => seen.push(`${socketModule.getConnection('agent')}/${socketModule.getConnection('visitor')}`))
    socketModule.connectAgentSocket(true)
    socketModule.connectVisitorSocket('visitor-token')
    stop()
    socketModule.disconnectAgentSocket()
    expect(seen).toEqual(['connecting/idle', 'connecting/connecting'])
    expect(socketModule.getConnection('visitor')).toBe('connecting')
  })

  test('closing a socket on purpose makes it idle', () => {
    const socket = socketModule.connectAgentSocket(true)
    socket.connected = true
    socket.fire('connect')
    socketModule.disconnectAgentSocket()
    expect(socketModule.getConnection('agent')).toBe('idle')
  })
})

describe('reconnecting at once', () => {
  const drop = (socket) => {
    socket.connected = true
    socket.fire('connect')
    socket.connected = false
    socket.fire('disconnect', 'transport close')
  }

  test('the network coming back closes the stuck attempt and connects again straight away', () => {
    const socket = socketModule.connectAgentSocket(true)
    drop(socket)
    setOnline(false)
    window.dispatchEvent(new Event('offline'))
    expect(socketModule.getConnection('agent')).toBe('offline')
    const before = socket.connectCalls
    setOnline(true)
    window.dispatchEvent(new Event('online'))
    expect(socket.connectCalls).toBe(before + 1)
    expect(socket.disconnectCalls).toBe(1)
    expect(socketModule.getConnection('agent')).toBe('reconnecting')
  })

  test('the network coming back while the socket never actually dropped simply shows connected again', () => {
    const socket = socketModule.connectAgentSocket(true)
    socket.connected = true
    socket.fire('connect')
    setOnline(false)
    window.dispatchEvent(new Event('offline'))
    expect(socketModule.getConnection('agent')).toBe('offline')
    setOnline(true)
    window.dispatchEvent(new Event('online'))
    expect(socketModule.getConnection('agent')).toBe('connected')
    expect(socket.disconnectCalls).toBe(0)
  })

  test('showing the tab again does the same, but not more than once every few seconds', () => {
    const socket = socketModule.connectAgentSocket(true)
    drop(socket)
    const before = socket.connectCalls
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(socket.connectCalls).toBe(before + 1)
    vi.advanceTimersByTime(3500)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(socket.connectCalls).toBe(before + 2)
  })

  test('a socket that is connected, or that was closed on purpose, is left alone', () => {
    const socket = socketModule.connectAgentSocket(true)
    socket.connected = true
    socket.fire('connect')
    window.dispatchEvent(new Event('online'))
    expect(socket.disconnectCalls).toBe(0)
    socketModule.disconnectAgentSocket()
    const calls = socket.connectCalls
    window.dispatchEvent(new Event('online'))
    expect(socket.connectCalls).toBe(calls)
  })

  test('a closed-by-the-server agent socket waits for the session renewal instead of being revived here', () => {
    const socket = socketModule.connectAgentSocket(true)
    socket.connected = true
    socket.fire('connect')
    socket.connected = false
    socket.fire('disconnect', 'io server disconnect')
    const before = socket.connectCalls
    window.dispatchEvent(new Event('online'))
    expect(socket.connectCalls).toBe(before)
  })

  test('the visitor socket is revived the same way', () => {
    const socket = socketModule.connectVisitorSocket('visitor-token')
    drop(socket)
    const before = socket.connectCalls
    window.dispatchEvent(new Event('online'))
    expect(socket.connectCalls).toBe(before + 1)
  })
})

describe('a handshake the server refused (Socket.IO does not retry that by itself)', () => {
  const refuse = (socket) => {
    socket.active = false
    socket.fire('connect_error', new Error('Unauthorized'))
  }

  test('the agent socket renews the session after a pause, and is opened again with the new token once renewed', async () => {
    refreshSession.mockImplementation(async () => {
      renewedListeners.forEach((callback) => callback())
      return 'ok'
    })
    const socket = socketModule.connectAgentSocket(true)
    const before = socket.connectCalls
    refuse(socket)
    expect(refreshSession).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2000)
    expect(refreshSession).toHaveBeenCalledTimes(1)
    expect(socket.connectCalls).toBe(before + 1)
    expect(socketModule.getConnection('agent')).toBe('reconnecting')
  })

  test('the pauses grow (2 s, 4 s, 8 s ...) while the renewal gets no answer, and stop when the connection is made', async () => {
    refreshSession.mockResolvedValue('error')
    const socket = socketModule.connectAgentSocket(true)
    refuse(socket)
    await vi.advanceTimersByTimeAsync(2000)
    expect(refreshSession).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(3999)
    expect(refreshSession).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(refreshSession).toHaveBeenCalledTimes(2)
    socket.connected = true
    socket.fire('connect')
    await vi.advanceTimersByTimeAsync(60000)
    expect(refreshSession).toHaveBeenCalledTimes(2)
  })

  test('when the server will not renew the session the person is signed out', async () => {
    refreshSession.mockResolvedValue('denied')
    const signedOut = vi.fn()
    window.addEventListener('session-expired', signedOut)
    refuse(socketModule.connectAgentSocket(true))
    await vi.advanceTimersByTimeAsync(2000)
    expect(signedOut).toHaveBeenCalledTimes(1)
    window.removeEventListener('session-expired', signedOut)
  })

  test('an error Socket.IO retries by itself is left to it', async () => {
    refreshSession.mockResolvedValue('ok')
    const socket = socketModule.connectAgentSocket(true)
    socket.fire('connect_error', new Error('xhr poll error')) // still active: its own backoff is running
    await vi.advanceTimersByTimeAsync(60000)
    expect(refreshSession).not.toHaveBeenCalled()
  })

  test('closing the socket on purpose cancels the pending try', async () => {
    refreshSession.mockResolvedValue('ok')
    refuse(socketModule.connectAgentSocket(true))
    socketModule.disconnectAgentSocket()
    await vi.advanceTimersByTimeAsync(60000)
    expect(refreshSession).not.toHaveBeenCalled()
  })

  test('a visitor socket the server closed itself (Socket.IO never retries that) is opened again after a pause', async () => {
    const socket = socketModule.connectVisitorSocket('visitor-token')
    socket.connected = true
    socket.fire('connect')
    socket.connected = false
    const before = socket.connectCalls
    socket.fire('disconnect', 'io server disconnect')
    await vi.advanceTimersByTimeAsync(2000)
    expect(socket.connectCalls).toBe(before + 1)
  })

  test('the visitor socket just connects again after the pause, and gives up after a few tries', async () => {
    const socket = socketModule.connectVisitorSocket('visitor-token')
    const before = socket.connectCalls
    refuse(socket)
    await vi.advanceTimersByTimeAsync(2000)
    expect(socket.connectCalls).toBe(before + 1)
    for (let i = 0; i < 12; i++) {
      refuse(socket)
      await vi.advanceTimersByTimeAsync(30000)
    }
    expect(socket.connectCalls).toBeLessThanOrEqual(before + 6)
  })
})
