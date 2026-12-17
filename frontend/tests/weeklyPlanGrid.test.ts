import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  hasCompleteCollectValues,
  normalizeCollectInput,
  reconcileCollectDates,
  togglePageSelection,
  validateCollectPaste,
} from '../src/lib/weeklyPlanGrid'

describe('weekly plan grid helpers', () => {
  it('normalizes leading zeros while preserving blank and explicit zero', () => {
    assert.equal(normalizeCollectInput('00042'), '42')
    assert.equal(normalizeCollectInput('000'), '0')
    assert.equal(normalizeCollectInput(''), '')
    assert.equal(normalizeCollectInput('  '), '')
  })

  it('detects completeness without treating blank as zero', () => {
    assert.equal(hasCompleteCollectValues([{ '2026-12-14': '', '2026-12-15': '0' }], ['2026-12-14', '2026-12-15']), false)
    assert.equal(hasCompleteCollectValues([{ '2026-12-14': '0', '2026-12-15': '12' }], ['2026-12-14', '2026-12-15']), true)
    assert.equal(hasCompleteCollectValues([], ['2026-12-14']), false)
  })

  it('validates rectangular TSV and lets blank cells clear values', () => {
    assert.deepEqual(validateCollectPaste('1\t0\r\n\t004', 0, 0, 2, 2), [
      { row: 0, column: 0, value: '1' },
      { row: 0, column: 1, value: '0' },
      { row: 1, column: 0, value: '' },
      { row: 1, column: 1, value: '4' },
    ])
  })

  it('rejects malformed or ragged TSV without returning partial writes', () => {
    assert.throws(() => validateCollectPaste('1\tx', 0, 0, 1, 2), /non-negative integers/)
    assert.throws(() => validateCollectPaste('1\t2\n3', 0, 0, 2, 2), /rectangular/)
  })

  it('rejects paste outside grid bounds', () => {
    assert.throws(() => validateCollectPaste('1\t2', 0, 1, 1, 2), /outside/)
  })

  it('retains values by date and reports entered dates removed from period', () => {
    assert.deepEqual(reconcileCollectDates(
      ['2026-12-14', '2026-12-15'],
      ['2026-12-15', '2026-12-16'],
      { '2026-12-14': '5', '2026-12-15': '0' },
    ), {
      values: { '2026-12-15': '0', '2026-12-16': '' },
      removedEnteredDates: ['2026-12-14'],
    })
  })

  it('keeps selections outside current page when toggling visible rows', () => {
    assert.deepEqual(
      [...togglePageSelection(new Set(['part-a', 'part-c']), ['part-a', 'part-b'], true)].sort(),
      ['part-a', 'part-b', 'part-c'],
    )
    assert.deepEqual(
      [...togglePageSelection(new Set(['part-a', 'part-b', 'part-c']), ['part-a', 'part-b'], false)].sort(),
      ['part-c'],
    )
  })
})
