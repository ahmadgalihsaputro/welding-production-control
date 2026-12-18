import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  hasCompleteCollectValues,
  normalizeCollectInput,
  reconcileCollectDates,
  togglePageSelection,
  validateCollectPaste,
  filterCollectRows,
  fillBlankCollectCells,
  nextCollectCell,
  applyCollectPaste,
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

  it('filters 330 part numbers in 33 lines without losing hidden quantities', () => {
    const rows = Array.from({ length: 330 }, (_, index) => ({
      partNumber: `PN-${String(index).padStart(3, '0')}`,
      line: `Line ${Math.floor(index / 10) + 1}`,
      values: { '2026-12-18': index === 320 ? '12' : '' },
    }))
    assert.equal(filterCollectRows(rows, '', 'all', 'all').length, 330)
    assert.deepEqual(filterCollectRows(rows, 'PN-320', 'all', 'filled').map((row) => row.partNumber), ['PN-320'])
    assert.equal(filterCollectRows(rows, '', 'Line 33', 'all').length, 10)
    assert.equal(rows[320].values['2026-12-18'], '12')
  })

  it('bulk zero fills only blanks of selected rows and leaves hidden rows untouched', () => {
    const rows = [
      { partNumber: 'A', values: { d1: '', d2: '10' } },
      { partNumber: 'B', values: { d1: '', d2: '0' } },
    ]
    assert.deepEqual(fillBlankCollectCells(rows, new Set(['A']), ['d1', 'd2']), [
      { partNumber: 'A', values: { d1: '0', d2: '10' } },
      rows[1],
    ])
    assert.equal(rows[0].values.d1, '')
  })

  it('Enter advances across rows while Tab and Shift+Tab retain native focus order', () => {
    assert.deepEqual(nextCollectCell('Enter', 0, 1, 330, 4), { row: 0, column: 2 })
    assert.deepEqual(nextCollectCell('Enter', 0, 3, 330, 4), { row: 1, column: 0 })
    assert.equal(nextCollectCell('Tab', 0, 1, 330, 4), null)
    assert.equal(nextCollectCell('Tab', 1, 0, 330, 4, true), null)
    assert.equal(nextCollectCell('Tab', 0, 0, 330, 4, true), null)
    assert.equal(nextCollectCell('Enter', 329, 3, 330, 4), null)
  })
  it('bulk zero retains out-of-period values on selected rows', () => {
    const rows = [{ partNumber: 'A', values: { d1: '', d2: '7', future: '8' } }]
    assert.deepEqual(fillBlankCollectCells(rows, new Set(['A']), ['d1', 'd2']), [
      { partNumber: 'A', values: { d1: '0', d2: '7', future: '8' } },
    ])
  })
  it('paste across a page boundary edits source rows, not hidden filtered rows', () => {
    const rows = Array.from({ length: 330 }, (_, index) => ({
      partNumber: `PN-${index}`, values: { d1: '0', d2: '0' },
    }))
    const pasted = validateCollectPaste('10\t0\n20\t30', 39, 0, 41, 2)
    const updated = applyCollectPaste(rows, [320, ...Array.from({ length: 39 }, (_, i) => i + 1), 329], ['d1', 'd2'], pasted)
    assert.deepEqual(updated[39].values, { d1: '10', d2: '0' })
    assert.deepEqual(updated[329].values, { d1: '20', d2: '30' })
    assert.deepEqual(updated[320].values, { d1: '0', d2: '0' })
    assert.equal(rows[329].values.d1, '0')
  })
})
