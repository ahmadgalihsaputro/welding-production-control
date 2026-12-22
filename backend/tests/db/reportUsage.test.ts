import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildMaterialUsage } from '../../src/modules/report/reportUsage.js'

test('material usage separates planned, requested, consumed, and returned', () => {
  const rows = buildMaterialUsage(
    [
      { partNumber: 'PN-A', type: 'Collect Pickup', qty: -120 },
      { partNumber: 'PN-A', type: 'Return Accepted', qty: 20 },
      { partNumber: 'PN-B', type: 'Collect Pickup', qty: -30 },
    ],
    [{ partNumber: 'PN-A', pcs: 100 }],
    [{ partNumber: 'PN-A', pcs: 150 }],
  )
  assert.deepEqual(rows, [
    { partNumber: 'PN-A', plannedPcs: 100, requestedPcs: 150, consumedPcs: 120, returnedPcs: 20, netPcs: 100 },
    { partNumber: 'PN-B', plannedPcs: 0, requestedPcs: 0, consumedPcs: 30, returnedPcs: 0, netPcs: 30 },
  ])
})

test('reversed pickups are not counted as consumed material', () => {
  const rows = buildMaterialUsage(
    [
      { partNumber: 'PN-A', type: 'Collect Pickup', qty: -50 },
      { partNumber: 'PN-A', type: 'Reversal', qty: 50, originalType: 'Collect Pickup' },
    ],
    [],
    [],
  )
  assert.equal(rows[0]?.consumedPcs, 0)
})

test('a reversed Store In never changes material usage', () => {
  const rows = buildMaterialUsage(
    [
      { partNumber: 'PN-A', type: 'Collect Pickup', qty: -40 },
      { partNumber: 'PN-A', type: 'Reversal', qty: -25, originalType: 'Store In' },
    ],
    [],
    [],
  )
  assert.equal(rows[0]?.consumedPcs, 40)
  assert.equal(rows[0]?.netPcs, 40)
})

test('material usage endpoint no longer returns raw ledger rows only', () => {
  const source = readFileSync(new URL('../../src/modules/report/report.ts', import.meta.url), 'utf8')
  const start = source.indexOf("router.get('/material-usage'")
  const route = source.slice(start, source.indexOf("router.get('/transactions'", start))
  assert.ok(route.includes('buildMaterialUsage'), 'route must use the planned/requested/consumed helper')
  assert.ok(route.includes('collectPlan'), 'route must read planned quantity from collect plans')
  assert.ok(route.includes('materialRequest'), 'route must read requested quantity from material requests')
})
