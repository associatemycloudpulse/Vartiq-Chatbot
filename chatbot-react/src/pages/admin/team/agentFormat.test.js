// Tests for the Team page display helpers (pages/admin/team/agentFormat.js). Run with `npm test`.
import { describe, expect, test } from 'vitest'
import { deviceLabel } from './agentFormat'

describe('deviceLabel', () => {
  test('names the browser and the system', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36')).toBe('Chrome on Windows')
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/126.0 Safari/537.36 Edg/126.0')).toBe('Edge on Windows')
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15')).toBe('Safari on macOS')
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0')).toBe('Firefox on Linux')
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/126.0 Mobile/15E148 Safari/604.1')).toBe('Chrome on iOS')
  })

  test('falls back to what is known, or to "Unknown device"', () => {
    expect(deviceLabel('curl/8.0')).toBe('Unknown device')
    expect(deviceLabel('')).toBe('Unknown device')
    expect(deviceLabel(undefined)).toBe('Unknown device')
    expect(deviceLabel('SomeApp (Android 14)')).toBe('Android')
  })
})
