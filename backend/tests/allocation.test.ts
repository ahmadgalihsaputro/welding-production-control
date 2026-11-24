import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AllocationConflictError,
  chooseAllocationShift,
  resolveShiftSlots,
} from '../src/lib/allocation.js'
import type { AllocationInput } from '../src/lib/allocation.js'

const shifts: AllocationInput['shifts'] = [
  { shift: 1, active: true, workHours: 8, start: '07:30', end: '16:30', breakStart: '11:30', breakEnd: '12:30' },
  { shift: 2, active: true, workHours: 8, start: '20:30', end: '04:30', breakStart: '00:30', breakEnd: '01:30' },
]

function input(overrides: Partial<AllocationInput> = {}): AllocationInput {
  return {
    shifts,
    loads: [
      { shift: 1, remainingQty: 100, cycleTime: 60 },
      { shift: 2, remainingQty: 10, cycleTime: 60 },
    ],
    newQty: 20,
    newCycleTime: 60,
    ...overrides,
  }
}

test('chooses the less loaded shift when admin does not request one', () => {
  assert.equal(chooseAllocationShift(input()).shift, 2)
})

test('rejects an over-capacity requested shift and suggests the feasible one', () => {
  assert.throws(
    () => chooseAllocationShift(input({ requestedShift: 1, newQty: 400 })),
    (error: unknown) => {
      assert.ok(error instanceof AllocationConflictError)
      assert.equal(error.suggestedShift, 2)
      return true
    },
  )
})

test('includes approved overtime in work-hours capacity', () => {
  const decision = chooseAllocationShift(
    input({
      shifts: [
        { shift: 1, active: true, workHours: 8, maxOvertimeMinutes: 60, start: '07:30', end: '16:30', breakStart: '11:30', breakEnd: '12:30' },
        shifts[1],
      ],
    }),
  )
  assert.equal(decision.loads.find((load) => load.shift === 1)?.capacityMinutes, 540)
})

test('includes approved overtime in time-range capacity', () => {
  const decision = chooseAllocationShift(
    input({
      shifts: [
        { shift: 1, active: true, maxOvertimeMinutes: 60, start: '07:30', end: '16:30', breakStart: '11:30', breakEnd: '12:30' },
        shifts[1],
      ],
    }),
  )
  assert.equal(decision.loads.find((load) => load.shift === 1)?.capacityMinutes, 540)
})

test('warns when cycle time is missing', () => {
  const decision = chooseAllocationShift(input({ newCycleTime: null }))
  assert.ok(decision.warnings.some((warning) => warning.includes('cycle time')))
})

test('keeps the requested shift when the load difference is within tolerance', () => {
  const decision = chooseAllocationShift(
    input({
      loads: [
        { shift: 1, remainingQty: 100, cycleTime: 60 },
        { shift: 2, remainingQty: 105, cycleTime: 60 },
      ],
      newQty: 0,
      requestedShift: 1,
    }),
  )
  assert.equal(decision.shift, 1)
})

test('resolves shift numbers from names and falls back to order', () => {
  assert.deepEqual(
    resolveShiftSlots([
      { name: 'Shift 2', start: '20:30' },
      { name: 'Custom Pagi', start: '07:30' },
    ]).map((row) => row.shift),
    [2, 1],
  )
  assert.deepEqual(
    resolveShiftSlots([
      { name: 'Pagi', start: '07:30' },
      { name: 'Malam', start: '20:30' },
    ]).map((row) => row.shift),
    [1, 2],
  )
})

test('drops extra shift configs that cannot map to shift 1 or 2', () => {
  assert.deepEqual(
    resolveShiftSlots([
      { name: 'Shift 1', start: '07:30' },
      { name: 'Shift 2', start: '20:30' },
      { name: 'Shift 3', start: '23:30' },
    ]).map((row) => row.shift),
    [1, 2],
  )
})

test('ignores trailing digits on unrelated shift names', () => {
  assert.deepEqual(
    resolveShiftSlots([
      { name: 'Batch 2', start: '07:30' },
      { name: 'Malam', start: '20:30' },
    ]).map((row) => row.shift),
    [1, 2],
  )
})

test('does not assign the same shift to duplicate explicit names', () => {
  assert.deepEqual(
    resolveShiftSlots([
      { name: 'Shift 1', start: '07:30' },
      { name: 'Shift 1', start: '08:30' },
      { name: 'Shift 2', start: '20:30' },
    ]).map((row) => row.shift),
    [1, 2],
  )
})

test('warns when every shift is over capacity', () => {
  const decision = chooseAllocationShift(
    input({
      loads: [
        { shift: 1, remainingQty: 500, cycleTime: 60 },
        { shift: 2, remainingQty: 500, cycleTime: 60 },
      ],
      newQty: 100,
      newCycleTime: 60,
    }),
  )
  assert.ok(decision.warnings.some((warning) => warning.includes('melebihi kapasitas')))
})
