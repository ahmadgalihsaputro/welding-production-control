import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  calculateScheduledWeeklyPlanEditPreview,
  WeeklyPlanRevisionConflictError,
} from '../../src/modules/weekly-plan/productionPlanning.service.js'

test('scheduled edit preview rejects a non-Robot G plan before reading replacement parts', async () => {
  let replacementPartsRead = false
  const client = {
    weeklyProductionPlan: {
      findUniqueOrThrow: async () => ({
        id: 'plan-1',
        revision: 2,
        status: 'approved',
        periodStart: new Date('2026-12-21T00:00:00.000Z'),
        periodEnd: new Date('2026-12-24T00:00:00.000Z'),
        lines: [{
          active: true,
          line: 'Robot H',
          part: { type: 'Assy' },
          days: [],
        }],
      }),
    },
    productionPart: {
      findMany: async () => {
        replacementPartsRead = true
        return []
      },
    },
  }

  await assert.rejects(
    calculateScheduledWeeklyPlanEditPreview(
      'plan-1',
      {
        revision: 2,
        periodStart: '2026-12-21',
        periodEnd: '2026-12-24',
        lines: [{ partNumber: 'PN-1', customerCollectQty: 10 }],
      },
      { calendar: { workdays: [1, 2, 3, 4, 5], holidays: [], workingOverrides: [] } } as never,
      client as never,
    ),
    /Only Robot G Assy plans can be edited/,
  )
  assert.equal(replacementPartsRead, false)
})

test('scheduled edit fingerprint changes when relevant Master Data changes after preview', async () => {
  let cycleTime = 60
  const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']
  const client = {
    weeklyProductionPlan: {
      findUniqueOrThrow: async () => ({
        id: 'plan-1',
        revision: 2,
        status: 'approved',
        periodStart: new Date('2026-12-21T00:00:00.000Z'),
        periodEnd: new Date('2026-12-24T00:00:00.000Z'),
        lines: [{
          id: 'line-1',
          partNumber: 'PN-1',
          model: 'MODEL-1',
          line: 'Robot G',
          customerCollectQty: 40,
          qtyPerKanban: 10,
          active: true,
          part: { type: 'Assy' },
          days: dates.map((date, index) => ({
            id: `day-${index}`,
            lineId: 'line-1',
            collectDate: new Date(`${date}T00:00:00.000Z`),
            customerCollectQty: 10,
            active: true,
          })),
        }],
      }),
    },
    productionPart: {
      findMany: async () => [{
        partNumber: 'PN-1',
        models: ['MODEL-1'],
        line: 'Robot G',
        type: 'Assy',
        process: 'Welding',
        status: 'active',
        placeholder: false,
        packaging: 10,
        cycleTime,
        updatedAt: new Date('2026-12-21T00:00:00.000Z'),
      }],
    },
    workArea: {
      findMany: async () => [{ line: 'Robot G', type: 'Assy', process: 'Welding' }],
    },
    queueItem: { findMany: async () => [] },
  }
  const config = {
    activeShift: { s1Active: true, s2Active: true },
    shiftCapacity: {
      s1: { normal: 480, overtime: 200, max: 680 },
      s2: { normal: 420, overtime: 150, max: 570 },
    },
    calendar: {
      source: 'app-setting',
      workdays: [1, 2, 3, 4, 5],
      holidays: [],
      workingOverrides: [],
    },
    warnings: [],
    readinessDetails: [],
  }
  const input = {
    revision: 2,
    periodStart: '2026-12-21',
    periodEnd: '2026-12-24',
    lines: [{ partNumber: 'PN-1', customerCollectQty: 40 }],
  }

  const first = await calculateScheduledWeeklyPlanEditPreview('plan-1', input, config as never, client as never)
  cycleTime = 120
  const changed = await calculateScheduledWeeklyPlanEditPreview('plan-1', input, config as never, client as never)

  assert.notEqual(first.previewFingerprint, changed.previewFingerprint)
})

test('scheduled edit preview rejects a stale revision before reading Master Data', async () => {
  let replacementPartsRead = false
  const client = {
    weeklyProductionPlan: {
      findUniqueOrThrow: async () => ({
        revision: 3,
        status: 'approved',
        lines: [],
      }),
    },
    productionPart: {
      findMany: async () => {
        replacementPartsRead = true
        return []
      },
    },
  }

  await assert.rejects(
    calculateScheduledWeeklyPlanEditPreview(
      'plan-1',
      {
        revision: 2,
        periodStart: '2026-12-21',
        periodEnd: '2026-12-24',
        lines: [{ partNumber: 'PN-1', customerCollectQty: 10 }],
      },
      {} as never,
      client as never,
    ),
    WeeklyPlanRevisionConflictError,
  )
  assert.equal(replacementPartsRead, false)
})
