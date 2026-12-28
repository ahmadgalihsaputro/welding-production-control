import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  getOverloadInfo,
  getReleaseInfo,
  getApprovalReleaseDisabledReasons,
  getWeeklyPlanDetailTabs,
  describeAllocationWarning,
  hasOverload,
  isReadinessWarning,
  summarizeWeeklyPlanReadiness,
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

  assert.deepStrictEqual(rolesForPath('/production/weekly-plan'), ['admin', 'leader'])
  assert.deepStrictEqual(rolesForPath('/production/weekly-plan/plan-saved'), ['admin', 'leader'])
  assert.deepStrictEqual(rolesForPath('/production/weekly-plan/edit/plan-saved'), ['admin'])
  assert.deepStrictEqual(rolesForPath('/production/weekly-plan/new'), ['admin'])
  assert.ok(rolesForPath('/production/weekly-plan/plan-saved').includes('leader'))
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

test('getApprovalReleaseDisabledReasons returns reasons when production prerequisites are missing', () => {
  const response = minimalResponse({
    operationalReady: false,
    readinessBlockers: ['CYCLE_TIME_MISSING:PN-1'],
  })
  const reasons = getApprovalReleaseDisabledReasons(response)

  assert.ok(reasons.length > 0)
  assert.ok(reasons.some((r) => r.includes('Prasyarat produksi belum terpenuhi')))
})

test('getApprovalReleaseDisabledReasons includes overload reason when overload exists', () => {
  const response = minimalResponse() as WeeklyPlanCalculateResponse
  response.weeklySummary.daysWithOverload = 1
  const reasons = getApprovalReleaseDisabledReasons(response)

  assert.ok(reasons.some((r) => r.includes('overload')))
})

test('getApprovalReleaseDisabledReasons identifies the disabled Stage 4 system gate', () => {
  const response = minimalResponse({
    operationalReady: false,
    readinessBlockers: ['STAGE4_OPERATIONS_DISABLED: operations are disabled'],
  })
  const reasons = getApprovalReleaseDisabledReasons(response)

  assert.ok(reasons.some((r) => r.includes('Operasi produksi belum dibuka')))
})

test('weekly plan readiness translates blockers and separates production data from system gate', () => {
  const summary = summarizeWeeklyPlanReadiness(minimalResponse({
    operationalReady: false,
    readinessBlockers: [
      'CYCLE_TIME_MISSING:PN-1',
      'PACKAGING_MISSING:PN-2',
      'SHIFT_CONFIG_INCOMPLETE: S1 operatorCount=0',
      'CALENDAR_SOURCE: production-calendar fallback',
      'STAGE4_OPERATIONS_DISABLED: operations are disabled',
    ],
  }))

  assert.deepEqual(summary.masterDataIssues, [
    'Cycle Time belum tersedia untuk PN-1.',
    'Qty packaging belum valid untuk PN-2.',
  ])
  assert.equal(summary.shiftNeedsReview, true)
  assert.equal(summary.calendarNeedsReview, true)
  assert.equal(summary.stage4Disabled, true)
  assert.equal(summary.productionReady, false)
  assert.doesNotMatch(JSON.stringify(summary), /operatorCount|production-calendar|STAGE4_OPERATIONS_DISABLED/)
})

test('closed Stage 4 gate does not mislabel complete production data as missing', () => {
  const summary = summarizeWeeklyPlanReadiness(minimalResponse({
    operationalReady: false,
    readinessBlockers: ['STAGE4_OPERATIONS_DISABLED: operations are disabled'],
  }))

  assert.equal(summary.productionReady, true)
  assert.equal(summary.stage4Disabled, true)
})

test('typed readiness details preserve shift values and group each issue once', () => {
  const summary = summarizeWeeklyPlanReadiness(minimalResponse({
    operationalReady: false,
    readinessBlockers: ['unstructured backend wording'],
    readinessDetails: [
      { code: 'SHIFT_OVERTIME_LIMIT', shift: 1, actualOvertimeMinutes: 201, expectedOvertimeMinutes: 200 },
      { code: 'CALENDAR_SOURCE', source: 'default' },
      { code: 'CYCLE_TIME_MISSING', partNumber: 'PN-1' },
      { code: 'CYCLE_TIME_MISSING', partNumber: 'PN-1' },
      { code: 'PACKAGING_MISSING', partNumber: 'PN-2' },
      { code: 'STAGE4_OPERATIONS_DISABLED' },
    ],
  } as any))

  assert.deepEqual(summary.masterDataIssues, [
    'Cycle Time belum tersedia untuk PN-1.',
    'Qty packaging belum valid untuk PN-2.',
  ])
  assert.deepEqual((summary as any).shiftIssues, [
    'Shift 1: lembur 201 menit melebihi batas 200 menit.',
  ])
  assert.deepEqual((summary as any).calendarIssues, [
    'Kalender produksi masih memakai kalender default.',
  ])
  assert.equal(summary.stage4Disabled, true)
  assert.equal(summary.productionReady, false)
})

test('weekly plan schedule status reflects whether scheduling operations are enabled', async () => {
  const view = await import('../src/lib/approvalReleaseView')
  const getStatus = (view as any).getWeeklyPlanScheduleStatus
  assert.equal(typeof getStatus, 'function')

  assert.equal(getStatus({
    planStatus: 'draft',
    hasPreview: false,
    hasSavedAllocation: false,
    released: false,
    operationsEnabled: false,
  }).title, 'Draft tersimpan')

  const closed = getStatus({
    planStatus: 'draft',
    hasPreview: true,
    hasSavedAllocation: false,
    released: false,
    operationsEnabled: false,
  })
  assert.equal(closed.title, 'Hasil hitung belum dikirim ke Antrean Assy')
  assert.match(closed.message, /Penjadwalan belum diaktifkan/)

  assert.equal(getStatus({
    planStatus: 'draft',
    hasPreview: true,
    hasSavedAllocation: false,
    released: false,
    operationsEnabled: null,
  }), null)

  const open = getStatus({
    planStatus: 'approved',
    hasPreview: false,
    hasSavedAllocation: true,
    released: false,
    operationsEnabled: true,
  })
  assert.equal(open.title, 'Belum dijadwalkan')
  assert.match(open.message, /Alokasi belum diterbitkan ke Antrean Assy/)

  assert.equal(getStatus({
    planStatus: 'approved',
    hasPreview: false,
    hasSavedAllocation: true,
    released: true,
    operationsEnabled: null,
  }).title, 'Sudah dijadwalkan')
})

test('warning display filters repeated configuration warnings and translates day warnings', () => {
  assert.equal(isReadinessWarning('SHIFT_CONFIG_INCOMPLETE: operatorCount=0'), true)
  assert.equal(isReadinessWarning('CALENDAR_SOURCE: default'), true)
  assert.equal(isReadinessWarning('OVERLOAD: raw message'), false)
  assert.equal(
    describeAllocationWarning('OVERLOAD: Kanban tidak muat pada kapasitas shift tanggal ini.'),
    'Kapasitas shift tidak cukup; unit yang tidak tertampung menjadi backlog.',
  )
  assert.doesNotMatch(
    describeAllocationWarning('NO_ACTIVE_SHIFT: neither S1 nor S2 are active'),
    /NO_ACTIVE_SHIFT|S1|S2/,
  )
})

test('locked Stage 4 tabs stay hidden while saved allocations remain readable as history', () => {
  const lockedTabs = getWeeklyPlanDetailTabs(false, true)
  const labels = lockedTabs.map((tab) => tab.label)

  assert.ok(labels.includes('Riwayat Alokasi'))
  assert.ok(!labels.includes('Data Tersimpan'))
  assert.ok(!labels.includes('Persetujuan Overload'))
  assert.ok(!labels.includes('Rilis Produksi'))
  assert.ok(!getWeeklyPlanDetailTabs(false, false).some((tab) => tab.value === 'tersimpan'))

  const activeTabs = getWeeklyPlanDetailTabs(true, false)
  assert.ok(activeTabs.some((tab) => tab.label === 'Persetujuan Overload'))
  assert.ok(activeTabs.some((tab) => tab.label === 'Rilis Produksi'))
})

test('getApprovalReleaseDisabledReasons asks for a preview when no result exists', () => {
  const reasons = getApprovalReleaseDisabledReasons(null)

  assert.deepEqual(reasons, ['Hitung preview sebelum melanjutkan.'])
})

test('weekly plan active list excludes cancelled; history filter includes only cancelled', () => {
  const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
  assert.match(list, /useState\('active'\)/)
  assert.match(list, /statusFilter === 'active' \? undefined : statusFilter/)
  assert.match(list, /Dibatalkan/)
})

test('released day rows show Released without changing approved plan status', () => {
  const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
  assert.match(list, /day\.releaseKey \|\| day\.releasedAt/)
  assert.match(list, /isScheduledPilot \? 'Siap \/ Terjadwal' : isReleased \? 'Released' : config\.label/)
  assert.match(list, /plan\.status === 'approved'/)
})

test('draft cancellation confirms and sends optional reason only when provided', () => {
  const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
  const types = readFileSync(new URL('../src/types/index.ts', import.meta.url), 'utf8')
  assert.match(list, /useConfirmation/)
  assert.match(list, /confirm\(\{/)
  assert.doesNotMatch(list, /window\.confirm/)
  assert.doesNotMatch(list, /prompt\(/)
  assert.match(types, /export interface WeeklyPlanCancelInput \{\s*reason\?: string/s)
})
