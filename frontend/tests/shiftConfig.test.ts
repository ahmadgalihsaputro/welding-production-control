import assert from 'node:assert/strict'
import { test } from 'node:test'

const localStorageStore = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => localStorageStore.get(key) ?? null,
    setItem: (key: string, value: string) => localStorageStore.set(key, value),
    removeItem: (key: string) => localStorageStore.delete(key),
  },
})

const { getShiftNumberAt, getProductionDateForShift, shiftWorkMinutes } = await import(
  '../src/data/productionPlanning.js'
)
const { setShiftConfigs } = await import('../src/data/shiftConfigStore.js')

const shiftOne = {
  id: 'db-1',
  name: 'Shift 1',
  start: '07:30',
  end: '16:30',
  breakStart: '11:30',
  breakEnd: '12:30',
  active: true,
  workHours: 8,
  operatorCount: 4,
}
const shiftTwo = {
  id: 'db-2',
  name: 'Shift 2',
  start: '20:30',
  end: '04:30',
  breakStart: '00:30',
  breakEnd: '01:30',
  active: true,
}

test('shift helpers use the loaded database shift rows', () => {
  setShiftConfigs([shiftOne, shiftTwo])
  assert.equal(getShiftNumberAt(new Date(2026, 10, 21, 8, 0)), 1)
  assert.equal(getShiftNumberAt(new Date(2026, 10, 21, 22, 0)), 2)
  assert.equal(getProductionDateForShift(2, new Date(2026, 10, 22, 1, 0)), '2026-11-21')
})

test('work hours override the start-end span when provided', () => {
  assert.equal(shiftWorkMinutes(shiftOne), 480)
})

test('renamed database shifts still map to shift numbers by order', () => {
  setShiftConfigs([
    { ...shiftOne, name: 'Pagi' },
    { ...shiftTwo, name: 'Malam' },
  ])
  assert.equal(getShiftNumberAt(new Date(2026, 10, 21, 8, 0)), 1)
  assert.equal(getShiftNumberAt(new Date(2026, 10, 21, 22, 0)), 2)
  assert.equal(getProductionDateForShift(2, new Date(2026, 10, 22, 1, 0)), '2026-11-21')
})

test('explicit shift names keep their number before order fallback', () => {
  setShiftConfigs([
    { ...shiftOne, name: 'Shift 2', start: '20:30', end: '04:30' },
    { ...shiftTwo, name: 'Pagi', start: '07:30', end: '16:30' },
  ])
  assert.equal(getShiftNumberAt(new Date(2026, 10, 21, 22, 0)), 2)
  assert.equal(getShiftNumberAt(new Date(2026, 10, 21, 8, 0)), 1)
})
