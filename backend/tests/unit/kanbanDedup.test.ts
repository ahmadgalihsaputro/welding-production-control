import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasCompletedSource, hasLegacyCompletedSource } from '../../src/shared/queue.js'

test('no completed source rows is not a duplicate', () => {
  assert.equal(hasCompletedSource([]), false)
})

test('null completed source is not a duplicate', () => {
  assert.equal(hasCompletedSource([{ sourceBarcodePayload: null }]), false)
})

test('matching completed source is a duplicate', () => {
  assert.equal(hasCompletedSource([{ sourceBarcodePayload: 'KAN-1' }]), true)
})

const canonical = JSON.stringify({
  version: 1,
  partNumber: 'P-1',
  line: 'A1',
  qty: 40,
  operator: 'Scan Operator',
  shift: 1,
  model: 'M-1',
  storeLocation: 'STORE',
  kanbanType: 'KD',
  partType: 'Assy',
  process: 'WELD',
  nextProcess: 'PAINT',
})

function legacyKanban(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    partNumber: 'P-1',
    line: 'A1',
    qty: 20,
    operator: 'Print Operator',
    shift: 1,
    model: 'M-1',
    storeLocation: 'STORE',
    kanbanType: 'KD',
    partType: 'Assy',
    process: 'WELD',
    nextProcess: 'PAINT',
    ...overrides,
  })
}

test('legacy completed box with null source matches printed kanban fields', () => {
  const boxes = [{ sourceBarcodePayload: null, kanban: legacyKanban() }]
  assert.equal(hasLegacyCompletedSource(boxes, canonical), true)
})

test('legacy completed box ignores operator and printed box quantity', () => {
  const boxes = [{ sourceBarcodePayload: null, kanban: legacyKanban({ operator: 'Other', qty: 5 }) }]
  assert.equal(hasLegacyCompletedSource(boxes, canonical), true)
})

test('legacy completed box with different model is not a duplicate', () => {
  const boxes = [{ sourceBarcodePayload: null, kanban: legacyKanban({ model: 'M-2' }) }]
  assert.equal(hasLegacyCompletedSource(boxes, canonical), false)
})

test('row with a populated source uses exact matching only', () => {
  const boxes = [{ sourceBarcodePayload: 'KAN-1', kanban: legacyKanban() }]
  assert.equal(hasLegacyCompletedSource(boxes, canonical), false)
})
