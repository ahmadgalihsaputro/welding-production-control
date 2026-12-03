import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveCollectTargetShift } from '../src/lib/collectShift.js'

type ResolveResult = ReturnType<typeof resolveCollectTargetShift>

const shifts = [
  { name: 'Shift 1', active: true, start: '07:00', end: '15:00', breakStart: '12:00', breakEnd: '13:00', maxOvertimeMinutes: 0 },
  { name: 'Shift 2', active: true, start: '15:00', end: '23:00', breakStart: '18:00', breakEnd: '19:00', maxOvertimeMinutes: 0 },
]

function rejected(result: ResolveResult) {
  assert.equal(result.ok, false)
  if (result.ok) assert.fail('expected rejection')
  return result
}

test('shift 1 scan targets shift 2 same day', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), shifts) // 09:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('shift 2 scan targets shift 1 next day', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T10:00:00.000Z'), shifts) // 17:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-01' })
})

test('outside active shift window is rejected', () => {
  const result = rejected(resolveCollectTargetShift(new Date('2026-11-30T17:30:00.000Z'), shifts)) // 00:30 Jakarta
  assert.equal(result.status, 400)
  assert.match(result.message, /Shift 1 07:00-15:00/)
  assert.match(result.message, /Shift 2 15:00-23:00/)
})

test('scan during break stays inside source shift', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T05:30:00.000Z'), shifts) // 12:30 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('scan during approved overtime stays inside source shift', () => {
  const overtimeShifts = shifts.map((shift, index) => {
    if (index === 0) return { ...shift, maxOvertimeMinutes: 60 }
    return { ...shift, start: '16:00' }
  })
  const result = resolveCollectTargetShift(new Date('2026-11-30T08:30:00.000Z'), overtimeShifts) // 15:30 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('overnight shift still targets the next day', () => {
  const overnightShifts = [shifts[0], { ...shifts[1], start: '20:30', end: '04:30', breakStart: '00:30', breakEnd: '01:30' }]
  const result = resolveCollectTargetShift(new Date('2026-11-30T18:00:00.000Z'), overnightShifts) // 01:00 Jakarta
  // 01:00 Jakarta on Dec 1 still belongs to the production day that started Nov 30.
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-01' })
})

test('overlapping active windows are rejected as ambiguous', () => {
  const overlapping = [shifts[0], { ...shifts[1], start: '09:00' }]
  const result = rejected(resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), overlapping)) // 09:00 Jakarta
  assert.equal(result.status, 400)
  assert.match(result.message, /ambig/i)
})

test('unmapped or inactive shift configs cannot resolve a source', () => {
  const result = rejected(
    resolveCollectTargetShift(
      new Date('2026-11-30T02:00:00.000Z'),
      [{ ...shifts[0], name: 'Pagi' }, { ...shifts[1], active: false }],
    ),
  )
  assert.equal(result.status, 400)
})

test('accepts unpadded clock strings from master data', () => {
  const unpadded = [
    { ...shifts[0], start: '7:0', end: '15:0', breakStart: '12:0', breakEnd: '13:0' },
    shifts[1],
  ]
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), unpadded) // 09:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('treats 24:00 as an end-of-day boundary', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-11-30T16:30:00.000Z'),
    [{ ...shifts[0], end: '24:00' }], // 23:30 Jakarta
  )
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('rejects invalid clock strings and 24:00 as a start', () => {
  const invalidClock = resolveCollectTargetShift(
    new Date('2026-11-30T02:00:00.000Z'),
    [{ ...shifts[0], start: '25:00' }],
  )
  const invalidMinute = resolveCollectTargetShift(
    new Date('2026-11-30T02:00:00.000Z'),
    [{ ...shifts[0], breakStart: '7:60' }],
  )
  const invalidStart = resolveCollectTargetShift(
    new Date('2026-11-30T02:00:00.000Z'),
    [{ ...shifts[0], start: '24:00' }],
  )
  assert.equal(rejected(invalidClock).status, 400)
  assert.equal(rejected(invalidMinute).status, 400)
  assert.equal(rejected(invalidStart).status, 400)
})
