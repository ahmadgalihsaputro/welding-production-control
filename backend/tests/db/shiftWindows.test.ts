import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { OFFICIAL_SHIFT_WINDOWS, resolveCollectTargetShift } from '../../src/shared/collectShift.js'

test('official shift windows stay fixed in Jakarta time', () => {
  assert.deepEqual(OFFICIAL_SHIFT_WINDOWS, {
    1: { start: '07:30', end: '20:29' },
    2: { start: '20:30', end: '07:29' },
  })
})

test('disabling the target shift keeps scans running in the active shift', () => {
  const shifts = [
    { name: 'Shift 1', active: true, start: '07:30', end: '16:30' },
    { name: 'Shift 2', active: false, start: '20:30', end: '04:30' },
  ]
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), shifts)
  assert.equal(result.ok, true)
})

test('scanning during an inactive source shift is still rejected', () => {
  const shifts = [
    { name: 'Shift 1', active: false, start: '07:30', end: '16:30' },
    { name: 'Shift 2', active: true, start: '20:30', end: '04:30' },
  ]
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), shifts)
  assert.equal(result.ok, false)
})

test('master data cannot persist custom shift hours', () => {
  const source = readFileSync(new URL('../../src/modules/master/master.ts', import.meta.url), 'utf8')
  const start = source.indexOf("router.post('/shifts'")
  const route = source.slice(start, source.indexOf("router.patch('/shifts", start))
  assert.ok(route.includes('OFFICIAL_SHIFT_WINDOWS'), 'shift upsert must use the official windows')
  assert.ok(
    route.indexOf('OFFICIAL_SHIFT_WINDOWS') < route.indexOf('prisma.shiftConfig.upsert'),
    'official hours must replace the client values before saving',
  )
})
