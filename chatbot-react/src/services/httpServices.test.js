// Tests for services/httpServices.js: GET answers reused within maxAge, and forgotten after any successful write.
// Run with `npm test`.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const get = vi.fn()
const post = vi.fn()
vi.mock('services/axiosInstance', () => ({ axiosInstance: { get, post } }))

const { apiGet, apiPost } = await import('./httpServices')

beforeEach(async () => {
  vi.useRealTimers()
  get.mockReset()
  post.mockReset()
  get.mockImplementation(async () => ({ data: { data: 'fresh' } }))
  post.mockResolvedValue({ data: {} })
  // A write forgets whatever an earlier test kept.
  await apiPost('reset', {})
  post.mockClear()
})

describe('apiGet with maxAge', () => {
  test('without maxAge every call asks the server', async () => {
    await apiGet('team')
    await apiGet('team')
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('reuses a recent answer for the same url and params', async () => {
    await apiGet('team', {}, { maxAge: 1000 })
    await apiGet('team', {}, { maxAge: 1000 })
    expect(get).toHaveBeenCalledTimes(1)
    await apiGet('team', { page: 2 }, { maxAge: 1000 })
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('asks again once the answer is older than maxAge', async () => {
    vi.useFakeTimers()
    await apiGet('team', {}, { maxAge: 1000 })
    vi.advanceTimersByTime(1500)
    await apiGet('team', {}, { maxAge: 1000 })
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('a failed request keeps nothing', async () => {
    get.mockRejectedValueOnce(new Error('network'))
    await expect(apiGet('team', {}, { maxAge: 1000 })).rejects.toThrow('network')
    await apiGet('team', {}, { maxAge: 1000 })
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('a successful write forgets kept answers', async () => {
    await apiGet('team', {}, { maxAge: 60000 })
    await apiPost('team/invite', {})
    await apiGet('team', {}, { maxAge: 60000 })
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('a failed write keeps them', async () => {
    await apiGet('team', {}, { maxAge: 60000 })
    post.mockRejectedValueOnce(new Error('boom'))
    await expect(apiPost('team/invite', {})).rejects.toThrow('boom')
    await apiGet('team', {}, { maxAge: 60000 })
    expect(get).toHaveBeenCalledTimes(1)
  })
})
