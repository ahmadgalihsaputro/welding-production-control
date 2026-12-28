import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildWeeklyPlanProgress, QueueItemForProgress } from '../../src/modules/weekly-plan/weeklyPlanProgress'

const baseItem: QueueItemForProgress = {
  id: 'q-1',
  no: 1,
  partNumber: '5220AU50',
  model: 'QA-MODEL',
  line: 'Robot G',
  targetShift: 1,
  productionDate: new Date('2026-12-14T00:00:00.000Z'),
  taken: 100,
  printedQty: 0,
  printedKanbans: 0,
  printStatus: 'pending',
  status: 'waiting',
  archived: false,
  scanEventId: null,
  kanbanId: null,
  collectPlanId: null,
  kanban: 'K-001',
}

test('buildWeeklyPlanProgress calculates totals and shift metrics correctly', () => {
  const items: QueueItemForProgress[] = [
    { ...baseItem, id: 'q-1', no: 1, targetShift: 1, printedKanbans: 1, printedQty: 100, printStatus: 'printed' },
    { ...baseItem, id: 'q-2', no: 2, targetShift: 1 },
    { ...baseItem, id: 'q-3', no: 3, targetShift: 2, archived: true },
  ]

  const result = buildWeeklyPlanProgress('plan-1', true, items, '2026-12-24T10:00:00.000Z')

  assert.equal(result.planId, 'plan-1')
  assert.equal(result.released, true)
  assert.equal(result.totals.plannedUnits, 2)
  assert.equal(result.totals.printedUnits, 1)
  assert.equal(result.totals.remainingUnits, 1)
  assert.equal(result.totals.cancelledUnits, 1)
  assert.equal(result.totals.cancelableUnits, 1)
  assert.equal(result.totals.percent, 50)

  assert.equal(result.shifts['1'].plannedUnits, 2)
  assert.equal(result.shifts['1'].printedUnits, 1)
  assert.equal(result.shifts['1'].cancelableUnits, 1)
  assert.equal(result.shifts['1'].percent, 50)

  assert.equal(result.shifts['2'].plannedUnits, 0)
  assert.equal(result.shifts['2'].cancelledUnits, 1)
  assert.equal(result.shifts['2'].cancelableUnits, 0)
  assert.equal(result.shifts['2'].percent, null)

  assert.equal(result.rows.length, 2)
  // Row 0: Shift 1
  assert.equal(result.rows[0].targetShift, 1)
  assert.equal(result.rows[0].queueItems.length, 2)
  assert.equal(result.rows[0].queueItems[0].id, 'q-1')
  assert.equal(result.rows[0].queueItems[0].cancelable, false)
  assert.equal(result.rows[0].queueItems[1].id, 'q-2')
  assert.equal(result.rows[0].queueItems[1].cancelable, true)

  // Row 1: Shift 2
  assert.equal(result.rows[1].targetShift, 2)
  assert.equal(result.rows[1].queueItems.length, 1)
  assert.equal(result.rows[1].queueItems[0].id, 'q-3')
  assert.equal(result.rows[1].queueItems[0].cancelable, false) // because archived
})
