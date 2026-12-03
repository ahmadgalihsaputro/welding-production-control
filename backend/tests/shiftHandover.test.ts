import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveCollectTargetShift } from '../src/lib/collectShift.js'
import {
  isWorkingDate,
  nextProductionDateKey,
  parseProductionCalendar,
  parseShiftHandoverEnabled,
} from '../src/lib/productionCalendar.js'

const shifts = [
  { name: 'Shift 1', active: true, start: '07:30', end: '16:30', breakStart: '12:00', breakEnd: '13:00', maxOvertimeMinutes: 0 },
  { name: 'Shift 2', active: true, start: '20:30', end: '04:30', breakStart: '00:30', breakEnd: '01:30', maxOvertimeMinutes: 0 },
]

test('assigned shift wins over the server clock window', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-12-03T10:00:00.000Z'), // 17:00 Jakarta, outside both windows
    shifts,
    { sourceShift: 1 },
  )
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-12-03' })
})

test('shift 2 after midnight hands over to the next production day', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-12-03T18:00:00.000Z'), // 01:00 Jakarta on Dec 4, inside Shift 2
    shifts,
    { sourceShift: 2 },
  )
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-04' })
})

test('handover skips calendar holidays and non-working days', () => {
  const calendar = parseProductionCalendar({
    workdays: [1, 2, 3, 4, 5],
    holidays: ['2026-12-04'],
  })
  // Friday Dec 4 is a holiday, Dec 5-6 are weekend, so Monday Dec 7 is next.
  const result = resolveCollectTargetShift(
    new Date('2026-12-03T15:00:00.000Z'), // 22:00 Jakarta on Thursday Dec 3
    shifts,
    { sourceShift: 2, calendar },
  )
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-07' })
})

test('rejects an assigned shift that is not configured active', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-12-03T10:00:00.000Z'),
    [{ ...shifts[0], active: false }, shifts[1]],
    { sourceShift: 1 },
  )
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.status, 400)
  assert.match(result.message, /Shift 1/)
})

test('calendar defaults to Monday-Saturday and honors holidays', () => {
  const calendar = parseProductionCalendar({ holidays: ['2026-12-05'] })
  assert.equal(calendar.workdays.length, 6)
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
