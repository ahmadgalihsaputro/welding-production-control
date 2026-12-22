import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  getStage4AllocationBlockers,
  type DailyAllocation,
} from '../../src/modules/weekly-plan/productionPlanning.service.js'
import { computePlanAllocations } from '../../src/modules/weekly-plan/productionPlanningCore.js'

test('zero releasable units block publication before persistence', () => {
  const allocation = {
    masterDataIssues: [],
    warnings: [],
    s1Units: [],
    s2Units: [],
  } as unknown as DailyAllocation

  assert.deepEqual(getStage4AllocationBlockers([allocation], []), ['NO_RELEASABLE_UNITS'])
})

test('partial backlog remains releasable when at least one unit fits', () => {
  const allocation = computePlanAllocations([{
    id: 'line-1',
    partNumber: 'PN-1',
    customerCollectQty: 1500,
    qtyPerKanban: 10,
    cycleTimeSeconds: 60,
    days: [{ id: 'day-1', lineId: 'line-1', collectDate: '2026-12-21', customerCollectQty: 1500 }],
  }]).dailyAllocations[0]

  assert.equal(allocation.lines[0].plannedQtyPcs, 1250)
  assert.equal(allocation.lines[0].backlogPcs, 250)
  assert.deepEqual(getStage4AllocationBlockers([allocation], []), [])
})
