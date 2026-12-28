import assert from 'node:assert/strict'
import { test } from 'node:test'
import { weeklyPlanListWhere } from '../../src/modules/weekly-plan/weeklyPlanList'

test('searches WPP, notes and part numbers across all pages before pagination', () => {
  const result = weeklyPlanListWhere(undefined, '  WPP-261217  ', new Date('2026-12-24T12:00:00.000Z'))
  assert.deepEqual(result.AND && Array.isArray(result.AND) && result.AND[1], { OR: [
    { planNumber: { contains: 'WPP-261217', mode: 'insensitive' } },
    { notes: { contains: 'WPP-261217', mode: 'insensitive' } },
    { lines: { some: { partNumber: { contains: 'WPP-261217', mode: 'insensitive' } } } },
    { lines: { some: { model: { contains: 'WPP-261217', mode: 'insensitive' } } } },
  ] })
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

test('completed past schedules move from active list to Riwayat without hiding unfinished work', () => {
  const today = new Date('2026-12-24T12:00:00.000Z')
  const history = weeklyPlanListWhere('history', '', today)
  assert.deepEqual(history, {
    status: 'approved',
    OR: [
      { productionEnd: { lt: new Date('2026-12-24T00:00:00.000Z') } },
      { productionEnd: null, periodEnd: { lt: new Date('2026-12-24T00:00:00.000Z') } },
    ],
    lines: {
      some: { days: { some: { releaseSlots: { some: { queueItems: { some: { archived: false } } } } } } },
      none: { days: { some: { releaseSlots: { some: { queueItems: { some: {
        archived: false,
        status: { not: 'complete' },
        printStatus: { not: 'printed' },
      } } } } } } },
    },
  })
  assert.deepEqual(weeklyPlanListWhere('active', '', today), {
    status: { not: 'cancelled' },
    NOT: history,
  })
})

test('invalid list status cannot turn the filter into an unrestricted query', () => {
  assert.throws(() => weeklyPlanListWhere('invalid', ''), /Invalid weekly plan status/)
})
