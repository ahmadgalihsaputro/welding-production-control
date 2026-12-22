import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveCollectTargetShift } from '../../src/shared/collectShift.js'
import {
  isWorkingDate,
  nextProductionDateKey,
  parseProductionCalendar,
  parseShiftHandoverEnabled,
} from '../../src/shared/productionCalendar.js'

const shifts = [
  { name: 'Shift 1', active: true, start: '07:30', end: '16:30' },
  { name: 'Shift 2', active: true, start: '20:30', end: '04:30' },
]

test('assigned shift never overrides the server clock window', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-12-03T14:00:00.000Z'), // 21:00 Jakarta, Shift 2 window
    shifts,
  )
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-04' })
})

test('shift 2 after midnight keeps the scan calendar date', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-12-03T18:00:00.000Z'), // 01:00 Jakarta on Dec 4
    shifts,
  )
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-04' })
})

test('login before handover does not affect the scan after handover', () => {
  const before = resolveCollectTargetShift(new Date('2026-12-03T12:00:00.000Z'), shifts) // 19:00
  const after = resolveCollectTargetShift(new Date('2026-12-03T14:00:00.000Z'), shifts) // 21:00
  assert.deepEqual(before, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-12-03' })
  assert.deepEqual(after, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-04' })
})

test('calendar defaults to Monday-Friday and honors holidays', () => {
  const calendar = parseProductionCalendar({ holidays: ['2026-12-05'] })
  assert.equal(calendar.workdays.length, 5)
  assert.equal(isWorkingDate('2026-12-04', calendar), true) // Friday
  assert.equal(isWorkingDate('2026-12-05', calendar), false) // holiday
  assert.equal(isWorkingDate('2026-12-06', calendar), false) // Sunday
  assert.equal(nextProductionDateKey('2026-12-04', calendar), '2026-12-07')
})

test('shift handover stays off unless explicitly enabled', () => {
  assert.equal(parseShiftHandoverEnabled(undefined), false)
  assert.equal(parseShiftHandoverEnabled({ enabled: false }), false)
  assert.equal(parseShiftHandoverEnabled(true), true)
  assert.equal(parseShiftHandoverEnabled({ enabled: true }), true)
})
