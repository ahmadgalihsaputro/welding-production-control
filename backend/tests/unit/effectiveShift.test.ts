import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectiveShiftForUser } from '../../src/shared/effectiveShift.js'
import { shiftForJakartaClock } from '../../src/shared/collectShift.js'

test('server clock picks shift 1 and shift 2 at the fixed boundaries', () => {
  assert.equal(shiftForJakartaClock(new Date('2026-11-30T00:29:59.000Z')), 2) // 07:29:59
  assert.equal(shiftForJakartaClock(new Date('2026-11-30T00:30:00.000Z')), 1) // 07:30:00
  assert.equal(shiftForJakartaClock(new Date('2026-11-30T13:29:59.000Z')), 1) // 20:29:59
  assert.equal(shiftForJakartaClock(new Date('2026-11-30T13:30:00.000Z')), 2) // 20:30:00
  assert.equal(shiftForJakartaClock(new Date('2026-11-30T16:59:59.000Z')), 2) // 23:59:59
  assert.equal(shiftForJakartaClock(new Date('2026-11-30T17:00:00.000Z')), 2) // 00:00:00
})

test('non_shift accounts use the server clock', () => {
  const user = { shiftMode: 'non_shift', shiftBase: 1, shiftAnchorDate: null }
  assert.equal(effectiveShiftForUser(user, new Date('2026-11-30T02:00:00.000Z')), 1) // 09:00
  assert.equal(effectiveShiftForUser(user, new Date('2026-11-30T14:00:00.000Z')), 2) // 21:00
})

test('rotating accounts use the stored rotation, not the clock', () => {
  const user = {
    shiftMode: 'rotating',
    shiftBase: 1,
    shiftAnchorDate: new Date('2026-01-05T00:00:00.000Z'),
  }
  // 2026-11-30 is an odd number of weeks after the anchor, so the shift flips.
  assert.equal(effectiveShiftForUser(user, new Date('2026-11-30T02:00:00.000Z')), 2)
  assert.equal(effectiveShiftForUser(user, new Date('2026-12-07T02:00:00.000Z')), 1)
})

test('unknown shift mode cannot be resolved', () => {
  const user = { shiftMode: 'static', shiftBase: 1, shiftAnchorDate: null }
  assert.equal(effectiveShiftForUser(user), null)
})
