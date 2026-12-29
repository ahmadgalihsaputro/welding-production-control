import assert from 'node:assert/strict'
import { test } from 'node:test'
import { productionProgressWindow, summarizeProductionProgress, summarizeStockStore } from '../../src/modules/dashboard/productionProgress.js'

test('dashboard keeps overnight Shift 2 on its scheduled production date', () => {
  const before = productionProgressWindow(new Date('2026-12-29T00:29:59Z'))
  const after = productionProgressWindow(new Date('2026-12-29T00:30:00Z'))
  assert.equal(before.productionDate, '2026-12-28')
  assert.equal(before.start.toISOString(), '2026-12-28T00:30:00.000Z')
  assert.equal(before.shift, 2)
  assert.equal(after.productionDate, '2026-12-29')
  assert.equal(after.shift, 1)
})

test('dashboard aggregates printed PCS by scheduled line or scheduled part', () => {
  const items = [
    { id: 'a', partNumber: 'PART-A', line: 'Robot G', taken: 150 },
    { id: 'b', partNumber: 'PART-B', line: 'Robot G', taken: 50 },
    { id: 'c', partNumber: 'PART-C', line: 'Robot H', taken: 20 },
  ]
  const jobs = [{ id: 'print-a', queueItemId: 'a' }, { id: 'extra', queueItemId: 'not-scheduled' }]
  const ledger = [
    { reference: 'PRINT:print-a', qty: 100, time: new Date('2026-12-28T01:15:00Z') },
    { reference: 'PRINT-RECOVER:a:100', qty: 25, time: new Date('2026-12-28T02:45:00Z') },
    { reference: 'PRINT:extra', qty: 40, time: new Date('2026-12-28T03:00:00Z') },
  ]
  const now = new Date('2026-12-28T03:10:00Z')
  const window = productionProgressWindow(now)

  const byLine = summarizeProductionProgress(items, jobs, ledger, window.start, now, 'line')
  assert.deepEqual(byLine.map(({ name, actual, target }) => [name, actual, target]), [
    ['Robot G', 125, 200],
    ['Robot H', 0, 20],
  ])
  assert.deepEqual(byLine[0].values, [0, 50, 50, 62.5])

  const byPart = summarizeProductionProgress(items.slice(0, 2), jobs, ledger, window.start, now, 'partNumber')
  assert.deepEqual(byPart.map(({ name, actual, target }) => [name, actual, target]), [
    ['PART-A', 125, 150],
    ['PART-B', 0, 50],
  ])
})

test('dashboard stock store lists parts for a selected line and average stock per line for all lines', () => {
  const stock = [
    { partNumber: 'A-1', category: 'Assy', store: 80, maxStore: 100, line: 'Robot G' },
    { partNumber: 'A-2', category: 'Assy', store: 140, maxStore: 100, line: 'Robot G' },
    { partNumber: 'A-3', category: 'Assy', store: 30, maxStore: 60, line: 'Robot H' },
    { partNumber: 'S-1', category: 'Sub Assy', store: 20, maxStore: 40, line: 'Robot G' },
    { partNumber: 'S-2', category: 'Sub Assy', store: 60, maxStore: 50, line: 'Robot G' },
    { partNumber: 'S-3', category: 'Sub Assy', store: 50, maxStore: 50, line: 'Robot H' },
    { partNumber: 'P-1', category: 'Press Part', store: 999, maxStore: 10, line: 'Robot G' },
  ]

  const assyRobotG = summarizeStockStore(stock, 'Assy', 'Robot G')
  assert.deepEqual(assyRobotG, [
    { name: 'A-1', actual: 80, max: 100, over: false },
    { name: 'A-2', actual: 140, max: 100, over: true },
  ])

  const subAll = summarizeStockStore(stock, 'Sub Assy')
  assert.deepEqual(subAll, [
    { name: 'Robot G', actual: 40, max: 45, over: false },
    { name: 'Robot H', actual: 50, max: 50, over: false },
  ])

  const assyAll = summarizeStockStore(stock, 'Assy')
  assert.deepEqual(assyAll, [
    { name: 'Robot G', actual: 110, max: 100, over: true },
    { name: 'Robot H', actual: 30, max: 60, over: false },
  ])
})
