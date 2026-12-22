import assert from 'node:assert/strict'
import { test } from 'node:test'
import { weeklyPlanListWhere } from '../../src/modules/weekly-plan/weeklyPlanList'

test('searches WPP, notes and part numbers across all pages before pagination', () => {
  assert.deepEqual(weeklyPlanListWhere(undefined, '  WPP-261217  '), {
    AND: [
      { status: { not: 'cancelled' } },
      { OR: [
        { planNumber: { contains: 'WPP-261217', mode: 'insensitive' } },
        { notes: { contains: 'WPP-261217', mode: 'insensitive' } },
        { lines: { some: { partNumber: { contains: 'WPP-261217', mode: 'insensitive' } } } },
        { lines: { some: { model: { contains: 'WPP-261217', mode: 'insensitive' } } } },
      ] },
    ],
  })
})

test('history excludes active plans and released filter uses daily release fields', () => {
  assert.deepEqual(weeklyPlanListWhere('cancelled', ''), { status: 'cancelled' })
  assert.deepEqual(weeklyPlanListWhere('released', ''), {
    status: 'approved',
    lines: { some: { days: { some: { OR: [
      { releaseKey: { not: null } },
      { releasedAt: { not: null } },
    ] } } } },
  })
})

test('invalid list status cannot turn the filter into an unrestricted query', () => {
  assert.throws(() => weeklyPlanListWhere('invalid', ''), /Invalid weekly plan status/)
})
