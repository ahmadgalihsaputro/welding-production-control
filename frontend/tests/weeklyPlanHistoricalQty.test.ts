import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { weeklyPlanFormReducer, type WeeklyPlanFormLine } from '../src/lib/weeklyPlanFormState'
import {
  distributeDays,
  hasCompleteWeeklyTotals,
  hasWeeklyQuantityChanged,
  reconcileDistributedDays,
  reconcileWeeklyPlanLines,
  runSaveAfterQtyLossConfirmation,
  restoreDistributedDays,
  toDailyPlanLines,
  weeklyQtyFromSavedDays,
} from '../src/lib/weeklyPlanLib'

const dates = ['2026-12-14', '2026-12-15']

describe('Weekly Plan historical Qty Collect', () => {
  test('new weekly order fills Master Data box sizes before distributing remaining PCS', () => {
    const workdays = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
    assert.deepEqual(distributeDays(117, workdays, 39).map((day) => day.customerCollectQty), [39, 39, 39, 0, 0])
    assert.deepEqual(distributeDays(100, workdays, 30).map((day) => day.customerCollectQty), [30, 30, 30, 10, 0])
    assert.deepEqual(distributeDays(12, workdays, 30).map((day) => day.customerCollectQty), [12, 0, 0, 0, 0])
  })
  test('restores saved daily quantities instead of redistributing weekly total', () => {
    const days = restoreDistributedDays([
      { collectDate: dates[0], customerCollectQty: 100 },
      { collectDate: dates[1], customerCollectQty: 72 },
    ], 172, dates, 10)

    assert.deepEqual(days.map((day) => day.customerCollectQty), [100, 72])
    assert.deepEqual(days.map((day) => day.cumulativeQty), [100, 172])
  })

  test('preserves explicit zero while blank weekly total stays incomplete', () => {
    const days = restoreDistributedDays([
      { collectDate: dates[0], customerCollectQty: 0 },
      { collectDate: dates[1], customerCollectQty: 72 },
    ], 72, dates, 10)

    assert.deepEqual(days.map((day) => day.customerCollectQty), [0, 72])
    assert.equal(hasCompleteWeeklyTotals([{ weeklyTotalQty: '' }]), false)
    assert.equal(hasCompleteWeeklyTotals([{ weeklyTotalQty: '0' }]), true)
  })

  test('legacy line without daily rows keeps equal-distribution fallback', () => {
    assert.deepEqual(
      restoreDistributedDays([], 172, dates, 10),
      distributeDays(172, dates, 10),
    )
  })

  test('period changes retain matching dates, zero new dates, and report removed demand', () => {
    const previousDays = restoreDistributedDays([
      { collectDate: dates[0], customerCollectQty: 100 },
      { collectDate: dates[1], customerCollectQty: 72 },
    ], 172, dates, 10)
    const result = reconcileDistributedDays(
      previousDays,
      ['2026-12-15', '2026-12-16'],
      10,
    )

    assert.deepEqual(result.distributedDays.map((day) => [day.collectDate, day.customerCollectQty]), [
      ['2026-12-15', 72],
      ['2026-12-16', 0],
    ])
    assert.deepEqual(result.removedDays.map((day) => [day.collectDate, day.customerCollectQty]), [
      ['2026-12-14', 100],
    ])
    assert.equal(result.distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0), 72)
  })

  test('daily API payload preserves quantities by date, including explicit zero', () => {
    const days = restoreDistributedDays([
      { collectDate: dates[0], customerCollectQty: 100 },
      { collectDate: dates[1], customerCollectQty: 0 },
    ], 100, dates, 10)

    assert.deepEqual(toDailyPlanLines([{ partNumber: 'PN-1', distributedDays: days }], dates), [{
      partNumber: 'PN-1',
      days: [
        { collectDate: dates[0], customerCollectQty: 100 },
        { collectDate: dates[1], customerCollectQty: 0 },
      ],
    }])
  })

  test('payload mapping rejects missing date values instead of silently converting them to zero', () => {
    const days = restoreDistributedDays([
      { collectDate: dates[0], customerCollectQty: 100 },
    ], 100, [dates[0]], 10)

    assert.throws(
      () => toDailyPlanLines([{ partNumber: 'PN-1', distributedDays: days }], dates),
      /every collect date/,
    )
  })

  test('explicit weekly quantity changes distribute whole boxes before the remainder', () => {
    assert.deepEqual(
      distributeDays(174, dates, 10).map((day) => day.customerCollectQty),
      [90, 84],
    )
  })

  test('leading-zero formatting and blur without numeric edits do not count as quantity changes', () => {
    assert.equal(hasWeeklyQuantityChanged('172', '172'), false)
    assert.equal(hasWeeklyQuantityChanged('000172', '172'), false)
    assert.equal(hasWeeklyQuantityChanged('172', '173'), true)
    assert.equal(hasWeeklyQuantityChanged('', '0'), true)
    assert.equal(hasWeeklyQuantityChanged('0', ''), true)
  })

  test('valid legacy plan without day rows restores its saved weekly total', () => {
    assert.deepEqual(
      restoreDistributedDays([], weeklyQtyFromSavedDays([], 172), dates, 10)
        .map((day) => day.customerCollectQty),
      [90, 82],
    )
    assert.equal(weeklyQtyFromSavedDays([{ collectDate: dates[0], customerCollectQty: 0 }], 172), 0)
  })

  test('form reconciliation is pure and preserves removed days across repeated date changes', () => {
    const initial: WeeklyPlanFormLine[] = [{
      partNumber: 'PN-1',
      packaging: 10,
      weeklyTotalQty: '172',
      productionLine: 'Robot G',
      masterDataStatus: 'OK',
      masterDataIssues: [],
      distributedDays: restoreDistributedDays([
        { collectDate: dates[0], customerCollectQty: 100 },
        { collectDate: dates[1], customerCollectQty: 72 },
      ], 172, dates, 10),
    }]
    const state = {
      period: { start: dates[0], end: dates[1], valid: true, collectDates: dates, workingDays: 2 },
      lines: initial,
      removedCollectQty: [],
    }
    const invalid = weeklyPlanFormReducer(state, { type: 'draftPeriod', field: 'end', value: '' })
    assert.deepEqual(invalid.lines, state.lines)
    assert.equal(invalid.period.valid, false)

    const applyReconcile = (current: typeof state, nextDates: string[]) => {
      const result = reconcileWeeklyPlanLines(current.lines, current.removedCollectQty, nextDates)
      return weeklyPlanFormReducer(current, {
        type: 'reconcile',
        period: { start: nextDates[0] ?? '', end: nextDates[nextDates.length - 1] ?? '' },
        dates: nextDates,
        lines: result.lines.map((line) => ({
          ...line,
          weeklyTotalQty: String(line.distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0)),
        })),
        removedCollectQty: result.removedByPart,
      })
    }
    const added = applyReconcile(invalid, [dates[0], dates[1], '2026-12-16'])
    assert.deepEqual(added.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 72, 0])
    assert.deepEqual(added.removedCollectQty, [])

    const removed = applyReconcile(added, [dates[1]])
    assert.deepEqual(removed.lines[0].distributedDays.map((day) => day.customerCollectQty), [72])
    assert.deepEqual(removed.removedCollectQty.flatMap((entry) => entry.days.map((day) => [day.collectDate, day.customerCollectQty])), [
      [dates[0], 100],
    ])
    const restored = applyReconcile(removed, dates)
    assert.deepEqual(restored.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 72])
    assert.deepEqual(restored.removedCollectQty, [])
    const cancelled = weeklyPlanFormReducer(removed, { type: 'restore', state })
    assert.deepEqual(cancelled, state)
  })

  test('cancelled quantity-loss confirmation never saves; confirmed flow saves exact date payload', async () => {
    const removed = [{
      partNumber: 'PN-1',
      days: restoreDistributedDays([
        { collectDate: dates[0], customerCollectQty: 100 },
      ], 100, [dates[0]], 10),
    }]
    const retained = restoreDistributedDays([
      { collectDate: dates[1], customerCollectQty: 72 },
    ], 72, [dates[1]], 10)
    let saves = 0
    let payload: unknown
    const askCancel = async () => false
    const askConfirm = async () => true
    const save = async () => {
      saves += 1
      payload = {
        notes: 'notes only',
        lines: toDailyPlanLines([{ partNumber: 'PN-1', distributedDays: retained }], [dates[1]]),
      }
    }

    assert.equal(await runSaveAfterQtyLossConfirmation(removed, askCancel, save), false)
    assert.equal(saves, 0)
    assert.equal(await runSaveAfterQtyLossConfirmation(removed, askConfirm, save), true)
    assert.equal(saves, 1)
    assert.deepEqual(payload, {
      notes: 'notes only',
      lines: [{ partNumber: 'PN-1', days: [{ collectDate: dates[1], customerCollectQty: 72 }] }],
    })
  })
})
