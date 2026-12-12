import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveCollectTargetShift } from '../../src/lib/collectShift.js'

type ResolveResult = ReturnType<typeof resolveCollectTargetShift>

const shifts = [
  { name: 'Shift 1', active: true, start: '07:30', end: '16:30' },
  { name: 'Shift 2', active: true, start: '20:30', end: '04:30' },
]

function rejected(result: ResolveResult) {
  assert.equal(result.ok, false)
  if (result.ok) assert.fail('expected rejection')
  return result
}

test('shift 1 scan targets shift 2 on the same calendar date', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), shifts) // 09:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('shift 2 scan at 21:00 targets shift 1 on the next production date', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T14:00:00.000Z'), shifts) // 21:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-01' })
})

test('07:29:59 Jakarta is still shift 2', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T00:29:59.000Z'), shifts)
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-11-30' })
})

test('07:30:00 Jakarta starts shift 1', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T00:30:00.000Z'), shifts)
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('20:29:59 Jakarta is still shift 1', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T13:29:59.000Z'), shifts)
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('20:30:00 Jakarta starts shift 2 and targets the next production date', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T13:30:00.000Z'), shifts)
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-01' })
})

test('midnight belongs to shift 2', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T17:00:00.000Z'), shifts) // 00:00 Dec 1 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-01' })
})

test('shift 2 after midnight targets shift 1 on the next production date', () => {
  const result = resolveCollectTargetShift(new Date('2026-12-04T18:00:00.000Z'), shifts) // 01:00 Dec 5 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-05' })
})

test('shift 2 target date skips production calendar holidays', () => {
  const result = resolveCollectTargetShift(
    new Date('2026-11-30T14:00:00.000Z'), // 21:00 Jakarta
    shifts,
    { workdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-01'] },
  )
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-02' })
})

test('next-day 07:29:59 is still shift 2', () => {
  const result = resolveCollectTargetShift(new Date('2026-12-05T00:29:59.000Z'), shifts)
  assert.deepEqual(result, { ok: true, sourceShift: 2, targetShift: 1, targetDate: '2026-12-05' })
})

test('configured windows cannot move the fixed shift boundary', () => {
  const configured = [
    { ...shifts[0], start: '06:00', end: '14:00' },
    { ...shifts[1], start: '14:00', end: '22:00' },
  ]
  const result = resolveCollectTargetShift(new Date('2026-11-30T07:00:00.000Z'), configured) // 14:00 Jakarta
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('inactive source shift is rejected', () => {
  const result = rejected(
    resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), [
      { ...shifts[0], active: false },
      shifts[1],
    ]),
  )
  assert.equal(result.status, 400)
  assert.match(result.message, /Shift 1/)
})

test('inactive target shift does not stop scans during the active shift', () => {
  const result = resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), [
    shifts[0],
    { ...shifts[1], active: false },
  ])
  assert.deepEqual(result, { ok: true, sourceShift: 1, targetShift: 2, targetDate: '2026-11-30' })
})

test('no mapped active config is rejected', () => {
  const result = rejected(
    resolveCollectTargetShift(new Date('2026-11-30T02:00:00.000Z'), [
      { ...shifts[0], name: 'Pagi' },
      { ...shifts[1], active: false },
    ]),
  )
  assert.equal(result.status, 400)
  assert.match(result.message, /Tidak ada konfigurasi shift aktif/)
})
