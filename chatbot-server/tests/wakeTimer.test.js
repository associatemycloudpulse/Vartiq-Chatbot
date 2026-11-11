// Unit tests for the wake timer that replaced the polling timers: it must sleep until the next job, run it on time,
// follow the "next due" time it is given, and never keep the process alive. Run with `npm test`.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createWakeTimer } from '../helpers/wakeTimer.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('wake timer', () => {
  test('does nothing until armed, then runs once at the due time', async () => {
    let runs = 0
    const timer = createWakeTimer(async () => {
      runs += 1
      return null
    }, 'test')
    await sleep(60)
    assert.equal(runs, 0)
    timer.arm(Date.now() + 40)
    await sleep(20)
    assert.equal(runs, 0)
    await sleep(80)
    assert.equal(runs, 1)
    await sleep(80)
    assert.equal(runs, 1)
  })

  test('arms itself again for the next due time that run() returns', async () => {
    const times = []
    const start = Date.now()
    let calls = 0
    const timer = createWakeTimer(async () => {
      times.push(Date.now() - start)
      calls += 1
      return calls < 3 ? Date.now() + 30 : null
    }, 'test')
    timer.arm(start + 30)
    await sleep(250)
    assert.equal(calls, 3)
  })

  test('an earlier time replaces a later one; a later time does not delay an earlier one', async () => {
    let runs = 0
    const timer = createWakeTimer(async () => {
      runs += 1
      return null
    }, 'test')
    timer.arm(Date.now() + 5000)
    timer.arm(Date.now() + 40)
    timer.arm(Date.now() + 5000)
    await sleep(120)
    assert.equal(runs, 1)
  })

  test('a failing run is logged and the timer can be armed again', async () => {
    let runs = 0
    const logged = []
    const original = console.error
    console.error = (message) => logged.push(message)
    try {
      const timer = createWakeTimer(async () => {
        runs += 1
        if (runs === 1) throw new Error('boom')
        return null
      }, 'test')
      timer.arm(Date.now() + 10)
      await sleep(60)
      assert.equal(runs, 1)
      assert.deepEqual(logged, ['[test] boom'])
      timer.arm(Date.now() + 10)
      await sleep(60)
      assert.equal(runs, 2)
    } finally {
      console.error = original
    }
  })

  test('stop() cancels the wait', async () => {
    let runs = 0
    const timer = createWakeTimer(async () => {
      runs += 1
      return null
    }, 'test')
    timer.arm(Date.now() + 30)
    timer.stop()
    await sleep(80)
    assert.equal(runs, 0)
  })
})
