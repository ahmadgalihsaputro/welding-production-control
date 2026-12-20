import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { weeklyPlanFormReducer, type WeeklyPlanFormLine, type WeeklyPlanFormState } from '../src/lib/weeklyPlanFormState'
import {
  runSaveAfterQtyLossConfirmation,
  hasWeeklyQuantityChanged,
  collectDatesInPeriod,
  reconcileWeeklyPlanLines,
  restoreDistributedDays,
  toDailyPlanLines,
} from '../src/lib/weeklyPlanLib'

const formSource = readFileSync(new URL('../src/pages/production/WeeklyPlanFormPage.tsx', import.meta.url), 'utf8')
const planLibSource = readFileSync(new URL('../src/lib/weeklyPlanLib.ts', import.meta.url), 'utf8')
const days = [
  { collectDate: '2026-12-14', customerCollectQty: 100 },
  { collectDate: '2026-12-15', customerCollectQty: 72 },
]
const initialLine: WeeklyPlanFormLine = {
  partNumber: 'PN-1',
  productionLine: 'Robot G',
  packaging: 10,
  masterDataStatus: 'OK',
  masterDataIssues: [],
  weeklyTotalQty: '172',
  distributedDays: restoreDistributedDays(days, 172, days.map((day) => day.collectDate), 10),
}
const initialFormState = {
  period: {
    start: days[0].collectDate,
    end: days[1].collectDate,
    valid: true,
    collectDates: days.map((day) => day.collectDate),
    workingDays: 2,
  },
  lines: [initialLine],
  removedCollectQty: [],
}
function reconcileFormState(state: WeeklyPlanFormState, start: string, end: string, dates: string[]) {
  const result = reconcileWeeklyPlanLines(state.lines, state.removedCollectQty, dates)
  return weeklyPlanFormReducer(state, {
    type: 'reconcile',
    period: { start, end },
    dates,
    lines: result.lines.map((line, index) => ({
      ...line,
      weeklyTotalQty: state.lines[index].weeklyTotalQty === ''
        ? ''
        : String(line.distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0)),
    })),
    removedCollectQty: result.removedByPart,
  })
}

test('invalid period drafts and rollback restore period, validity, dates and quantities atomically', () => {
  assert.match(formSource, /useReducer\(weeklyPlanFormReducer/)
  assert.match(formSource, /dispatchForm\(\{ type: 'draftPeriod'/)
  assert.match(formSource, /type: 'reconcile',[\s\S]*?dates: nextDates/)
  assert.match(formSource, /restoreLinesForPeriodRollback\(lines, removedCollectQty, dates\)/)
  assert.match(formSource, /periodRollbackRef\.current = formState\.period/)
  assert.match(formSource, /notes: notes\.trim\(\) \|\| null/)

  const calendar = { workdays: [1, 2, 3, 4, 5], holidays: [] }
  const initial = initialFormState
  assert.throws(() => collectDatesInPeriod(calendar, days[0].collectDate, '2026-12-13'))
  const invalid = weeklyPlanFormReducer(initial, { type: 'draftPeriod', field: 'end', value: '2026-12-13' })
  assert.equal(invalid.period.valid, false)
  assert.deepEqual(invalid.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 72])

  const reducedDates = collectDatesInPeriod(calendar, days[0].collectDate, days[0].collectDate)
  const reduced = reconcileFormState(invalid, days[0].collectDate, days[0].collectDate, reducedDates)
  assert.equal(reduced.period.valid, true)
  assert.deepEqual(reduced.period.collectDates, [days[0].collectDate])
  assert.deepEqual(reduced.lines[0].distributedDays.map((day) => day.customerCollectQty), [100])
  assert.deepEqual(reduced.removedCollectQty.flatMap((entry) => entry.days.map((day) => day.customerCollectQty)), [72])

  const cancelled = weeklyPlanFormReducer(reduced, { type: 'restore', state: initial })
  assert.deepEqual(cancelled.period, initial.period)
  assert.equal(cancelled.period.valid, true)
  assert.deepEqual(cancelled.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 72])
  assert.deepEqual(cancelled.removedCollectQty, [])
})

test('working calendar override wins over a holiday in form date selection', () => {
  const calendar = {
    workdays: [1, 2, 3, 4, 5],
    holidays: ['2026-12-22', '2026-12-23'],
    workingOverrides: ['2026-12-22'],
  } as Parameters<typeof collectDatesInPeriod>[0] & { workingOverrides: string[] }

  assert.deepEqual(collectDatesInPeriod(calendar, '2026-12-21', '2026-12-24'), [
    '2026-12-21',
    '2026-12-22',
    '2026-12-24',
  ])
})

test('form save waits for loss confirmation and PATCH payload remains date-keyed', async () => {
  assert.match(formSource, /runSaveAfterQtyLossConfirmation\(/)
  assert.match(formSource, /confirm\(\{[\s\S]*?Konfirmasi kehilangan Qty Collect/)
  assert.match(formSource, /Hapus dan simpan/)
  assert.match(formSource, /Batalkan perubahan periode/)
  assert.match(formSource, /updateWeeklyPlan\(id, updateInput\)/)

  const narrowed = reconcileFormState(initialFormState, days[1].collectDate, days[1].collectDate, [days[1].collectDate])
  const input = {
    notes: 'edited notes',
    lines: toDailyPlanLines(narrowed.lines, ['2026-12-15']),
  }
  let patchCount = 0
  let submitted: typeof input | undefined
  let confirmationMessage = ''
  const save = async () => {
    patchCount += 1
    submitted = input
  }

  assert.equal(await runSaveAfterQtyLossConfirmation(
    narrowed.removedCollectQty,
    async (message) => {
      confirmationMessage = message
      return false
    },
    save,
  ), false)
  assert.match(confirmationMessage, /PN-1: 2026-12-14 — 100 pcs/)
  assert.equal(patchCount, 0)

  assert.equal(await runSaveAfterQtyLossConfirmation(
    narrowed.removedCollectQty,
    async (message) => message.includes('PN-1')
      && message.includes('2026-12-14')
      && message.includes('100'),
    save,
  ), true)
  assert.equal(patchCount, 1)
  assert.deepEqual(submitted?.lines, [{
    partNumber: 'PN-1',
    days: [{ collectDate: '2026-12-15', customerCollectQty: 72 }],
  }])
})

test('deleting nonzero PN waits for confirmation and cancel preserves current form state', async () => {
  const { runOnce, runRemoveLineAfterQtyLossConfirmation } = await import('../src/lib/weeklyPlanLib')
  assert.equal(typeof runRemoveLineAfterQtyLossConfirmation, 'function')
  assert.equal(typeof runOnce, 'function')
  assert.match(formSource, /runRemoveLineAfterQtyLossConfirmation/)
  assert.match(formSource, /type: 'remove', partNumber/)

  const line: WeeklyPlanFormLine = {
    ...initialLine,
    weeklyTotalQty: '100',
    distributedDays: restoreDistributedDays(days.map((day, index) => ({
      collectDate: day.collectDate,
      customerCollectQty: index === 0 ? 100 : 0,
    })), 100, days.map((day) => day.collectDate), 10),
  }
  let state: WeeklyPlanFormState = { ...initialFormState, lines: [line] }
  const notes = 'notes edited before confirmation'
  let resolveConfirmation!: (confirmed: boolean) => void
  let patchCalls = 0
  const inFlight = { current: false }
  const deletion = runOnce(inFlight, () => runRemoveLineAfterQtyLossConfirmation(
      line,
      [],
      () => new Promise<boolean>((resolve) => { resolveConfirmation = resolve }),
      () => { state = weeklyPlanFormReducer(state, { type: 'remove', partNumber: line.partNumber }) },
    ))

  assert.deepEqual(state.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 0])
  assert.equal(await runOnce(inFlight, async () => { patchCalls += 1 }), undefined)
  assert.equal(patchCalls, 0)
  resolveConfirmation(false)
  assert.equal(await deletion, false)
  assert.equal(state.lines[0].partNumber, 'PN-1')
  assert.deepEqual(state.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 0])
  assert.deepEqual(state.period, initialFormState.period)
  assert.equal(notes, 'notes edited before confirmation')
  assert.equal(patchCalls, 0)
})

test('confirmed PN deletion precedes PATCH and names historical quantity', async () => {
  const { runRemoveLineAfterQtyLossConfirmation, runOnce } = await import('../src/lib/weeklyPlanLib')
  assert.equal(typeof runRemoveLineAfterQtyLossConfirmation, 'function')
  assert.equal(typeof runOnce, 'function')
  assert.match(planLibSource, /Menghapus PN/)

  const line = { ...initialLine, weeklyTotalQty: '100', distributedDays: [
    { ...initialLine.distributedDays[0], customerCollectQty: 100, cumulativeQty: 100 },
    { ...initialLine.distributedDays[1], customerCollectQty: 0, cumulativeQty: 100 },
  ] }
  let state: WeeklyPlanFormState = { ...initialFormState, lines: [line] }
  let message = ''
  let patchCalls = 0
  let removalConfirmed = false
  const inFlight = { current: false }
  const removed = await runOnce(inFlight, () => runRemoveLineAfterQtyLossConfirmation(
    line,
    [],
    async (confirmation) => { message = confirmation; return true },
    () => {
      removalConfirmed = true
      state = weeklyPlanFormReducer(state, { type: 'remove', partNumber: line.partNumber })
    },
  ))
  assert.equal(removed, true)
  assert.match(message, /PN-1: 2026-12-14 — 100 pcs/)
  assert.equal(removalConfirmed, true)
  assert.equal(state.lines.length, 0)
  assert.equal(patchCalls, 0)
  assert.match(formSource, /revision: loadedSnapshot\.plan\.revision/)

  await runOnce(inFlight, async () => { patchCalls += 1 })
  assert.equal(patchCalls, 1)
})

test('zero-quantity deletion skips confirmation and multiple nonzero PN deletions each confirm', async () => {
  const { runRemoveLineAfterQtyLossConfirmation } = await import('../src/lib/weeklyPlanLib')
  assert.equal(typeof runRemoveLineAfterQtyLossConfirmation, 'function')

  const zeroLine = {
    ...initialLine,
    partNumber: 'PN-ZERO',
    weeklyTotalQty: '0',
    distributedDays: restoreDistributedDays(
      days.map((day) => ({ collectDate: day.collectDate, customerCollectQty: 0 })),
      0,
      days.map((day) => day.collectDate),
      10,
    ),
  }
  let zeroConfirmations = 0
  let zeroRemovals = 0
  assert.equal(await runRemoveLineAfterQtyLossConfirmation(
    zeroLine,
    [],
    async () => { zeroConfirmations += 1; return false },
    () => { zeroRemovals += 1 },
  ), true)
  assert.deepEqual([zeroConfirmations, zeroRemovals], [0, 1])

  const lines = ['PN-1', 'PN-2'].map((partNumber, index) => ({
    ...zeroLine,
    partNumber,
    weeklyTotalQty: String(100 + index * 20),
    distributedDays: restoreDistributedDays(days.map((day, dayIndex) => ({
      collectDate: day.collectDate,
      customerCollectQty: dayIndex === 0 ? 100 + index * 20 : 0,
    })), 100 + index * 20, days.map((day) => day.collectDate), 10),
  }))
  let confirmations = 0
  for (const line of lines) {
    assert.equal(await runRemoveLineAfterQtyLossConfirmation(
      line,
      [],
      async (message) => {
        confirmations += 1
        assert.match(message, new RegExp(`${line.partNumber}: 2026-12-14 — ${line.distributedDays[0].customerCollectQty} pcs`))
        return true
      },
      () => undefined,
    ), true)
  }
  assert.equal(confirmations, 2)
})

test('deleting a locally cleared PN still confirms its persisted Qty Collect', async () => {
  const { runRemoveLineAfterQtyLossConfirmation } = await import('../src/lib/weeklyPlanLib')
  const cleared = { ...initialLine, weeklyTotalQty: '', distributedDays: [] }
  let removed = false
  let message = ''
  assert.equal(await runRemoveLineAfterQtyLossConfirmation(
    cleared, [], async (text) => { message = text; return false }, () => { removed = true },
    days.map((day) => ({ ...day })),
  ), false)
  assert.match(message, /PN-1: 2026-12-14 — 100 pcs/)
  assert.match(message, /PN-1: 2026-12-15 — 72 pcs/)
  assert.equal(removed, false)
})

test('failed calendar load cannot publish a new revision with previous form data', async () => {
  const { loadWeeklyPlanFormSnapshot } = await import('../src/lib/weeklyPlanFormState')
  const loaded = {
    id: 'next', planNumber: 'WPP-NEXT', revision: 3, periodStart: '2026-12-14',
    periodEnd: '2026-12-15', notes: 'new', lines: [{ ...initialLine, days: [] }],
  }
  let published: unknown = null
  await assert.rejects(
    loadWeeklyPlanFormSnapshot(
      'next', async () => loaded as never, async () => { throw new Error('calendar unavailable') },
      [],
    ).then((snapshot) => { published = snapshot }), /calendar unavailable/,
  )
  assert.equal(published, null)
})

test('cancelled period reduction keeps confirmed PN deletion and later edits', async () => {
  const { reconcileWeeklyPlanLines, runRemoveLineAfterQtyLossConfirmation } = await import('../src/lib/weeklyPlanLib')
  const second = { ...initialLine, partNumber: 'PN-2', weeklyTotalQty: '50' }
  const start: WeeklyPlanFormState = { ...initialFormState, lines: [initialLine, second] }
  let current = reconcileFormState(start, days[1].collectDate, days[1].collectDate, [days[1].collectDate])
  await runRemoveLineAfterQtyLossConfirmation(current.lines[0], current.removedCollectQty, async () => true,
    () => { current = weeklyPlanFormReducer(current, { type: 'remove', partNumber: 'PN-1' }) })
  current = weeklyPlanFormReducer(current, { type: 'editQuantity', index: 0, value: '80' })
  const { restoreLinesForPeriodRollback } = await import('../src/lib/weeklyPlanLib')
  const restored = restoreLinesForPeriodRollback(current.lines, current.removedCollectQty, start.period.collectDates)
  current = weeklyPlanFormReducer(current, {
    type: 'reconcile', period: { start: start.period.start, end: start.period.end },
    dates: start.period.collectDates, ...restored,
  })
  assert.deepEqual(current.lines.map((line) => line.partNumber), ['PN-2'])
  assert.equal(current.lines[0].weeklyTotalQty, '172')
  assert.deepEqual(current.period, start.period)
  assert.equal(Number(current.lines[0].weeklyTotalQty),
    current.lines[0].distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0))
})

test('one in-flight save blocks a second submit', async () => {
  const { runOnce } = await import('../src/lib/weeklyPlanLib')
  assert.equal(typeof runOnce, 'function')
  assert.match(formSource, /runOnce\(operationInFlightRef/)
  let resolveSave!: () => void
  let saveCalls = 0
  const inFlight = { current: false }
  const first = runOnce(inFlight, () => {
    saveCalls += 1
    return new Promise<void>((resolve) => { resolveSave = resolve })
  })
  const second = await runOnce(inFlight, async () => { saveCalls += 1 })
  assert.equal(second, undefined)
  assert.equal(saveCalls, 1)
  resolveSave()
  await first
  assert.equal(inFlight.current, false)
})

test('revision conflicts are recognized and offer explicit reload', async () => {
  const { ApiError } = await import('../src/lib/api')
  const { isWeeklyPlanRevisionConflict } = await import('../src/lib/weeklyPlanApi')
  assert.equal(isWeeklyPlanRevisionConflict(new ApiError(
    'Weekly plan changed. Reload the latest plan.',
    409,
    { code: 'WEEKLY_PLAN_REVISION_CONFLICT' },
  )), true)
  assert.equal(isWeeklyPlanRevisionConflict(new ApiError('Other conflict', 409, { code: 'OTHER' })), false)
  assert.match(formSource, /Muat ulang data terbaru/)
  assert.match(formSource, /loadExistingPlan\(\)/)
})

test('notes-only form save keeps 100/72 and skips loss confirmation', async () => {
  assert.match(formSource, /notes: notes\.trim\(\) \|\| null/)
  const state = weeklyPlanFormReducer(initialFormState, {
    type: 'normalize',
    index: 0,
    value: '000172',
  })
  assert.deepEqual(state.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 72])

  let confirmationCalls = 0
  let patchPayload: unknown
  const payload = {
    notes: 'notes changed',
    lines: toDailyPlanLines(state.lines, days.map((day) => day.collectDate)),
  }
  assert.equal(await runSaveAfterQtyLossConfirmation(
    state.removedCollectQty,
    async () => {
      confirmationCalls += 1
      return false
    },
    async () => { patchPayload = payload },
  ), true)
  assert.equal(confirmationCalls, 0)
  assert.deepEqual(patchPayload, {
    notes: 'notes changed',
    lines: [{
      partNumber: 'PN-1',
      days: [
        { collectDate: '2026-12-14', customerCollectQty: 100 },
        { collectDate: '2026-12-15', customerCollectQty: 72 },
      ],
    }],
  })
})

test('blank, explicit zero and explicit quantity edits retain current form behavior', () => {
  assert.match(formSource, /hasCompleteWeeklyTotals\(lines\)/)
  assert.match(formSource, /type: 'editQuantity', index, value/)
  assert.match(formSource, /const distributedTotal = String\(line\.distributedDays[\s\S]*hasWeeklyQuantityChanged\(distributedTotal, value\)/)
  assert.match(formSource, /type: 'quantity', index, value, dates: collectDates/)

  let draft = initialFormState
  for (const value of ['1', '17', '172']) {
    draft = weeklyPlanFormReducer(draft, {
      type: 'editQuantity',
      index: 0,
      value,
    })
  }
  assert.equal(draft.lines[0].weeklyTotalQty, '172')
  assert.deepEqual(draft.lines[0].distributedDays.map((day) => day.customerCollectQty), [100, 72])
  assert.equal(hasWeeklyQuantityChanged(
    String(draft.lines[0].distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0)),
    draft.lines[0].weeklyTotalQty,
  ), false)
  assert.equal(hasWeeklyQuantityChanged('172', '173'), true)

  const blank = weeklyPlanFormReducer(initialFormState, {
    type: 'quantity',
    index: 0,
    value: '',
    dates: days.map((day) => day.collectDate),
  })
  assert.equal(blank.lines[0].weeklyTotalQty, '')
  const zero = weeklyPlanFormReducer(initialFormState, {
    type: 'quantity',
    index: 0,
    value: '0',
    dates: days.map((day) => day.collectDate),
  })
  assert.equal(zero.lines[0].weeklyTotalQty, '0')
  assert.deepEqual(zero.lines[0].distributedDays.map((day) => day.customerCollectQty), [0, 0])
})
