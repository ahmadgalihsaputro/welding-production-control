import assert from 'node:assert/strict'
import { test } from 'node:test'
import { weeklyPlanCreateFingerprint } from '../../src/modules/weekly-plan/weeklyPlanCreateIdempotency.js'

test('creation fingerprint ignores line and day ordering but detects changed demand', () => {
  const input = {
    planNumber: 'WPP-TEST',
    periodStart: '2026-12-21',
    periodEnd: '2026-12-22',
    notes: 'pilot',
    lines: [
      { partNumber: 'PN-B', days: [
        { collectDate: '2026-12-22', customerCollectQty: 20 },
        { collectDate: '2026-12-21', customerCollectQty: 10 },
      ] },
      { partNumber: 'PN-A', customerCollectQty: 30 },
    ],
  } as const
  const reordered = {
    ...input,
    lines: [
      input.lines[1],
      { ...input.lines[0], days: [...input.lines[0].days].reverse() },
    ],
  }
  assert.equal(weeklyPlanCreateFingerprint(input), weeklyPlanCreateFingerprint(reordered))
  assert.notEqual(
    weeklyPlanCreateFingerprint(input),
    weeklyPlanCreateFingerprint({ ...input, lines: [input.lines[1], { ...input.lines[0], days: [
      { collectDate: '2026-12-21', customerCollectQty: 11 },
      { collectDate: '2026-12-22', customerCollectQty: 20 },
    ] }] }),
  )
})
