import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanAllocations } from '../../src/modules/weekly-plan/productionPlanningCore.js'
import { buildReleaseSnapshot, readReleaseSnapshot } from '../../src/modules/weekly-plan/weeklyPlanReleaseSnapshot.js'

const line = {
  planId: 'plan-1',
  partNumber: 'TEST-PART',
  line: 'Robot G',
  model: 'TEST-MODEL',
  createdAt: new Date('2026-12-13'),
  qtyPerKanban: 78,
  qtyPerKanbanSource: 'packaging',
  part: { type: 'Assy', process: 'Welding', packaging: 78, updatedAt: new Date('2026-12-12') },
}
const collectDate = '2026-12-14'
const productionDate = '2026-12-15'

function allocationDay() {
  const [allocation] = computePlanAllocations([{
    id: 'line-1',
    partNumber: line.partNumber,
    customerCollectQty: 172,
    qtyPerKanban: 78,
    cycleTimeSeconds: 60,
    days: [{ id: 'day-1', lineId: 'line-1', collectDate, customerCollectQty: 172 }],
  }]).dailyAllocations
  const calculatedLine = allocation.lines[0]
  return {
    allocation: { ...allocation, productionDate },
    calculatedLine,
    day: {
      id: 'day-1',
      lineId: 'line-1',
      collectDate: new Date(collectDate),
      productionDate: new Date(productionDate),
      customerCollectQty: 172,
      plannedKanban: 2,
      partialPcs: 16,
      allocationStatus: allocation.allocationStatus,
      targetShift: null,
      plannedQtyPcs: calculatedLine.plannedQtyPcs,
      backlogPcs: calculatedLine.backlogPcs,
      s1NormalMinutes: 78,
      s2NormalMinutes: 78,
      allocationSnapshot: null,
      line,
    },
  }
}

test('snapshot round-trips approved full boxes with overproduction and bound backlog', () => {
  const { allocation, calculatedLine, day } = allocationDay()
  assert.equal(calculatedLine.plannedQtyPcs, 234)
  const stored = buildReleaseSnapshot(day, allocation, calculatedLine, false)
  const snapshot = readReleaseSnapshot({ ...day, allocationSnapshot: JSON.parse(JSON.stringify(stored)) })
  assert.ok(snapshot)
  assert.equal(snapshot.version, 2)
  assert.deepEqual([snapshot.planId, snapshot.dayId, snapshot.lineId], ['plan-1', 'day-1', 'line-1'])
  assert.deepEqual([snapshot.partNumber, snapshot.collectDate, snapshot.productionDate], ['TEST-PART', collectDate, productionDate])
  assert.deepEqual([snapshot.s1Pcs, snapshot.s2Pcs, snapshot.backlogPcs], [156, 78, 0])
  assert.deepEqual([snapshot.roundedTargetPcs, snapshot.roundingPcs], [234, 62])
  assert.deepEqual(snapshot.units, [
    { shift: 1, sequence: 0, pcs: 78, isPartial: false, durationSeconds: 4680 },
    { shift: 1, sequence: 1, pcs: 78, isPartial: false, durationSeconds: 4680 },
    { shift: 2, sequence: 2, pcs: 78, isPartial: false, durationSeconds: 4680 },
  ])
})

test('version 1 snapshots remain readable without inferred duration or rounding', () => {
  const { allocation, calculatedLine, day } = allocationDay()
  const current = JSON.parse(JSON.stringify(buildReleaseSnapshot(day, allocation, calculatedLine, false)))
  const legacy = {
    ...current,
    version: 1,
    units: current.units.map(({ durationSeconds: _durationSeconds, ...unit }: { durationSeconds: number }) => unit),
  }
  delete legacy.roundedTargetPcs
  delete legacy.roundingPcs

  const snapshot = readReleaseSnapshot({ ...day, allocationSnapshot: legacy })
  assert.equal(snapshot?.version, 1)
  assert.equal('roundedTargetPcs' in (snapshot ?? {}), false)
  assert.equal('durationSeconds' in (snapshot?.units[0] ?? {}), false)
})

test('partial snapshot units require explicit partial-box opt-in', () => {
  const { allocation, calculatedLine, day } = allocationDay()
  const partialAllocation = {
    ...allocation,
    s1Units: [allocation.s1Units[0], {
      ...allocation.s1Units[0], sequence: 2, pcs: 16, durationSeconds: 960, isPartial: true,
    }],
    s2Units: [{ ...allocation.s2Units[0], sequence: 1 }],
  }
  const partialLine = { ...calculatedLine, s1Pcs: 94, s2Pcs: 78, plannedQtyPcs: 172 }
  const partialDay = { ...day, plannedQtyPcs: 172, backlogPcs: 0 }
  const stored = buildReleaseSnapshot(partialDay, partialAllocation, partialLine, true)
  const snapshot = readReleaseSnapshot({ ...partialDay, allocationSnapshot: JSON.parse(JSON.stringify(stored)) })
  assert.deepEqual(snapshot?.units, [
    { shift: 1, sequence: 0, pcs: 78, isPartial: false, durationSeconds: 4680 },
    { shift: 1, sequence: 2, pcs: 16, isPartial: true, durationSeconds: 960 },
    { shift: 2, sequence: 1, pcs: 78, isPartial: false, durationSeconds: 4680 },
  ])
  assert.throws(() => buildReleaseSnapshot(partialDay, partialAllocation, partialLine, false), /Invalid allocation snapshot/)
})

test('snapshot validation rejects mismatched identity, dates, PCS totals and unit sequence', () => {
  const { allocation, calculatedLine, day } = allocationDay()
  const stored = buildReleaseSnapshot(day, allocation, calculatedLine, false)
  const snapshot = JSON.parse(JSON.stringify(stored))
  for (const change of [
    { version: 3 },
    { planId: 'different-plan' },
    { dayId: 'different-day' },
    { partNumber: 'different-part' },
    { collectDate: productionDate },
    { productionDate: collectDate },
    { s1Pcs: 78, s2Pcs: 156 },
    { units: [snapshot.units[0], snapshot.units[0], snapshot.units[2]] },
  ]) {
    assert.equal(readReleaseSnapshot({ ...day, allocationSnapshot: { ...snapshot, ...change } }), null)
  }
  assert.equal(readReleaseSnapshot({ ...day, backlogPcs: 1, allocationSnapshot: snapshot }), null)
  assert.equal(readReleaseSnapshot({ ...day, plannedQtyPcs: 233, allocationSnapshot: snapshot }), null)
})

test('legacy fallback requires explicit shift and proof of whole boxes from stored quantities', () => {
  const { day } = allocationDay()
  assert.equal(readReleaseSnapshot(day), null, 'never infer a shift from minutes')
  const singleShift = {
    ...day, targetShift: 2, s1NormalMinutes: null, customerCollectQty: 156,
    plannedQtyPcs: 156, backlogPcs: 0, partialPcs: 0,
  }
  assert.deepEqual(readReleaseSnapshot(singleShift)?.units, [
    { shift: 2, sequence: 0, pcs: 78, isPartial: false },
    { shift: 2, sequence: 1, pcs: 78, isPartial: false },
  ])
  assert.equal(readReleaseSnapshot({ ...singleShift, allocationSnapshot: { version: 2 } }), null)
  assert.equal(readReleaseSnapshot({ ...singleShift, plannedKanban: 1 }), null)
  assert.equal(readReleaseSnapshot({ ...singleShift, s1NormalMinutes: 10 }), null)
  assert.equal(readReleaseSnapshot({ ...singleShift, productionDate: null }), null)
  const changedPart = { ...line.part, updatedAt: new Date('2026-12-14') }
  assert.equal(readReleaseSnapshot({ ...singleShift, line: { ...line, part: changedPart } }), null)
})
