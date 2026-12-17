import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  getOverloadInfo,
  getReleaseInfo,
  getApprovalReleaseDisabledReasons,
  hasOverload,
} from '../src/lib/approvalReleaseView'
import type { WeeklyPlanCalculateResponse } from '../src/types'

// Minimal test response with operationalReady = true
function minimalResponse(overrides: Partial<WeeklyPlanCalculateResponse> = {}): WeeklyPlanCalculateResponse {
  return {
    operationalReady: true,
    persistResult: null,
    weeklySummary: {
      totalMinutes: 0,
      totalBacklogMinutes: 0,
      totalBacklogPcs: 0,
      daysWithOverload: 0,
      daysWithMasterDataMissing: 0,
      daysWithForcedOvertime: 0,
    },
    dailyAllocations: [],
    plan: {
      id: 'test-plan',
      status: 'active',
      revision: 1,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
      lines: [],
    },
    ...overrides,
  }
}

test('rolesForPath guards weekly plan detail routes by the list menu roles', async () => {
  const { rolesForPath } = await import('../src/config/access')

  assert.deepStrictEqual(rolesForPath('/production/weekly-plan'), ['admin'])
  assert.deepStrictEqual(rolesForPath('/production/weekly-plan/plan-saved'), ['admin'])
  assert.deepStrictEqual(rolesForPath('/production/weekly-plan/edit/plan-saved'), ['admin'])
  assert.ok(!rolesForPath('/production/weekly-plan/plan-saved').includes('leader'))
})

test('hasOverload returns false for null/undefined response', () => {
  assert.strictEqual(hasOverload(null), false)
  assert.strictEqual(hasOverload(undefined), false)
})

test('hasOverload returns true when daysWithOverload > 0', () => {
  const response = minimalResponse()
  response.weeklySummary.daysWithOverload = 2
  assert.strictEqual(hasOverload(response), true)
})

test('hasOverload returns false when no overload days', () => {
  const response = minimalResponse()
  response.weeklySummary.daysWithOverload = 0
  assert.strictEqual(hasOverload(response), false)
})

test('getOverloadInfo returns empty details when no overload days', () => {
  const response = minimalResponse()
  const info = getOverloadInfo(response)

  assert.strictEqual(info.daysWithOverload, 0)
  assert.strictEqual(info.totalOverloadMinutes, 0)
  assert.strictEqual(info.totalBacklogPcs, 0)
  assert.strictEqual(info.allocationDetails.length, 0)
})

test('getOverloadInfo extracts data from overload days correctly', () => {
  const response = minimalResponse() as WeeklyPlanCalculateResponse
  response.weeklySummary = {
    totalMinutes: 0,
    totalBacklogMinutes: 120,
    totalBacklogPcs: 50,
    daysWithOverload: 2,
    daysWithMasterDataMissing: 0,
    daysWithForcedOvertime: 0,
  }
  response.dailyAllocations = [
    {
      collectDate: '2026-12-14T00:00:00.000Z',
      productionDate: '2026-12-14',
      totalMinutes: 60,
      overloadMinutes: 30,
      allocationStatus: 'OVERLOAD',
      warnings: [],
      masterDataIssues: [],
      targetShift: 1,
      normalMinutes: 30,
      overtimeMinutes: 0,
      normalSpareMinutes: 0,
      overtimeSpareMinutes: 0,
      totalSpareMinutes: 0,
      s1Units: [],
      s2Units: [],
      backlogUnits: [{ partNumber: 'P001', pcs: 25 }],
      partShiftAllocations: [],
      lines: [],
    },
    {
      collectDate: '2026-12-15T00:00:00.000Z',
      productionDate: '2026-12-15',
      totalMinutes: 120,
      overloadMinutes: 90,
      allocationStatus: 'OVERLOAD',
      warnings: [],
      masterDataIssues: [],
      targetShift: 2,
      normalMinutes: 30,
      overtimeMinutes: 0,
      normalSpareMinutes: 0,
      overtimeSpareMinutes: 0,
      totalSpareMinutes: 0,
      s1Units: [],
      s2Units: [],
      backlogUnits: [{ partNumber: 'P002', pcs: 25 }],
      partShiftAllocations: [],
      lines: [],
    },
  ]

  const info = getOverloadInfo(response)

  assert.strictEqual(info.daysWithOverload, 2)
  assert.strictEqual(info.totalOverloadMinutes, 120)
  assert.strictEqual(info.totalBacklogPcs, 50)
  assert.strictEqual(info.allocationDetails.length, 2)
})

test('getReleaseInfo joins demand from plan days and sums allocation lines', () => {
  const response = minimalResponse({
    dailyAllocations: [
      {
        collectDate: '2026-12-14T00:00:00.000Z',
        productionDate: '2026-12-14',
        totalMinutes: 60,
        overloadMinutes: 40,
        allocationStatus: 'OVERLOAD',
        warnings: [],
        masterDataIssues: [],
        targetShift: 1,
        normalMinutes: 60,
        overtimeMinutes: 0,
        normalSpareMinutes: 0,
        overtimeSpareMinutes: 0,
        totalSpareMinutes: 0,
        s1Units: [],
        s2Units: [],
        backlogUnits: [{ partNumber: 'P001', sequence: 1, pcs: 50, durationMinutes: 10, isPartial: false }],
        partShiftAllocations: [],
        lines: [
          {
            lineId: 'L1',
            partNumber: 'P001',
            plannedQtyPcs: 100,
            totalMinutes: 60,
            cycleTimeSeconds: 36,
            masterDataStatus: 'OK',
            s1Pcs: 60,
            s2Pcs: 40,
            backlogPcs: 50,
          },
        ],
      },
    ],
    plan: {
      id: 'test-plan',
      status: 'draft',
      revision: 1,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
      lines: [
        {
          id: 'L1',
          lineId: 'L1',
          lineName: 'Line 1',
          days: [
            { id: 'L1-2026-12-14', collectDate: '2026-12-14T00:00:00.000Z', customerCollectQty: 200 },
          ],
        },
      ],
    },
  })

  const info = getReleaseInfo(response)

  assert.strictEqual(info.totalDemand, 200)
  assert.strictEqual(info.totalAllocated, 100)
  assert.strictEqual(info.totalBacklog, 50)
  assert.strictEqual(info.totalOverload, 40)
  assert.strictEqual(info.allocatedDays, 1)
  assert.strictEqual(info.overloadedDays, 1)
})

test('getReleaseInfo ignores plan lines without a matching collect date', () => {
  const response = minimalResponse({
    dailyAllocations: [
      {
        collectDate: '2026-12-15T00:00:00.000Z',
        productionDate: '2026-12-15',
        totalMinutes: 0,
        overloadMinutes: 0,
        allocationStatus: 'OK',
        warnings: [],
        masterDataIssues: [],
        targetShift: null,
        normalMinutes: 0,
        overtimeMinutes: 0,
        normalSpareMinutes: 0,
        overtimeSpareMinutes: 0,
        totalSpareMinutes: 0,
        s1Units: [],
        s2Units: [],
        backlogUnits: [],
        partShiftAllocations: [],
        lines: [],
      },
    ],
    plan: {
      id: 'test-plan',
      status: 'draft',
      revision: 1,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
      lines: [
        {
          id: 'L1',
          lineId: 'L1',
          lineName: 'Line 1',
          days: [
            { id: 'L1-2026-12-14', collectDate: '2026-12-14T00:00:00.000Z', customerCollectQty: 200 },
          ],
        },
      ],
    },
  })

  const info = getReleaseInfo(response)

  assert.strictEqual(info.totalDemand, 0)
  assert.strictEqual(info.totalAllocated, 0)
  assert.strictEqual(info.allocatedDays, 0)
})

test('getApprovalReleaseDisabledReasons returns reasons when not operationally ready', () => {
  const response = minimalResponse({ operationalReady: false })
  const reasons = getApprovalReleaseDisabledReasons(response)

  assert.ok(reasons.length > 0)
  assert.ok(reasons.some((r) => r.includes('siap operasional')))
})

test('getApprovalReleaseDisabledReasons includes overload reason when overload exists', () => {
  const response = minimalResponse() as WeeklyPlanCalculateResponse
  response.weeklySummary.daysWithOverload = 1
  const reasons = getApprovalReleaseDisabledReasons(response)

  assert.ok(reasons.some((r) => r.includes('overload')))
})

test('getApprovalReleaseDisabledReasons includes Stage 4 gate reason regardless of state', () => {
  const response = minimalResponse()
  const reasons = getApprovalReleaseDisabledReasons(response)

  assert.ok(reasons.some((r) => r.includes('Stage 4 belum diaktifkan')))
})

test('getApprovalReleaseDisabledReasons returns at least 2 reasons for null response', () => {
  const reasons = getApprovalReleaseDisabledReasons(null)

  assert.ok(reasons.length >= 2)
})

test('weekly plan active list excludes cancelled; history filter includes only cancelled', () => {
  const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
  assert.match(list, /useState<'active' \| 'cancelled'>\('active'\)/)
  assert.match(list, /statusFilter === 'active' \? undefined : statusFilter/)
  assert.match(list, /Cancelled history|Riwayat dibatalkan/)
})

test('released day rows show Released without changing approved plan status', () => {
  const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
  assert.match(list, /day\.releaseKey \|\| day\.releasedAt/)
  assert.match(list, />Released</)
  assert.match(list, /plan\.status === 'approved'/)
})

test('draft cancellation confirms and sends optional reason only when provided', () => {
  const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
  const types = readFileSync(new URL('../src/types/index.ts', import.meta.url), 'utf8')
  assert.match(list, /window\.confirm/)
  assert.doesNotMatch(list, /prompt\(/)
  assert.match(types, /export interface WeeklyPlanCancelInput \{\s*reason\?: string/s)
})
