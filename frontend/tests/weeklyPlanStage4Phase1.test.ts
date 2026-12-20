import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

// Phase 1 — frontend types match the actual backend calculate contract
// (backend/src/routes/weeklyPlan.ts response shape, no invented fields).

test('DailyAllocation type carries the full backend contract', () => {
  const types = read('../src/types/index.ts')
  // 5 allocation statuses used by the backend
  for (const status of [
    'OK',
    'MASTER_DATA_MISSING',
    'KANBAN_FORCED_OVERTIME',
    'OVERLOAD',
    'NO_ACTIVE_SHIFT',
  ]) {
    assert.ok(types.includes(`'${status}'`), `allocationStatus missing ${status}`)
  }
  // per-line fields from backend
  for (const field of ['partNumber', 's1Pcs', 's2Pcs', 'backlogPcs']) {
    assert.ok(types.includes(field), `DailyAllocation.lines missing ${field}`)
  }
  // day-level fields from backend
  for (const field of ['warnings', 'masterDataIssues', 'partShiftAllocations', 's1Units', 's2Units', 'backlogUnits']) {
    assert.ok(types.includes(field), `DailyAllocation missing ${field}`)
  }
})

test('WeeklySummary and PartShiftAllocation types mirror productionPlanningCore', () => {
  const types = read('../src/types/index.ts')
  for (const field of [
    'totalMinutes',
    'totalBacklogMinutes',
    'totalBacklogPcs',
    'daysWithOverload',
    'daysWithMasterDataMissing',
    'daysWithForcedOvertime',
  ]) {
    assert.ok(types.includes(field), `WeeklySummary missing ${field}`)
  }
  for (const field of ['totalPcs', 'normalMinutes', 'overtimeMinutes', 'isPartial', 'durationMinutes']) {
    assert.ok(types.includes(field), `allocation type missing ${field}`)
  }
})

test('WeeklyPlanCalculateResponse includes operationalReady, persistResult, weeklySummary', () => {
  const types = read('../src/types/index.ts')
  assert.ok(types.includes('WeeklyPlanCalculateResponse'))
  assert.ok(types.includes('operationalReady'))
  assert.ok(types.includes('persistResult'))
  assert.ok(types.includes('weeklySummary'))
  assert.ok(types.includes('dailyAllocations'))
})

test('calculateWeeklyPlan sends preview-only POST without persist params when called without options', () => {
  const api = read('../src/lib/weeklyPlanApi.ts')
  assert.ok(api.includes('calculateWeeklyPlan'))
  assert.ok(api.includes('/weekly-plan/${id}/calculate'))
  // Default call (no options) produces a preview-only POST; persist= only added when options.persist is true.
  assert.ok(api.includes('if (options.persist) search.set'))
  assert.ok(api.includes('if (options.persistOverwrite) search.set'))
  assert.ok(api.includes('WeeklyPlanCalculateResponse'))
})

test('calculateWeeklyPlan with persist=true sends persist param', () => {
  const api = read('../src/lib/weeklyPlanApi.ts')
  assert.ok(api.includes("search.set('persist', '1')"))
})

test('calculateWeeklyPlan with persistOverwrite=true sends that param', () => {
  const api = read('../src/lib/weeklyPlanApi.ts')
  assert.ok(api.includes("search.set('persistOverwrite', '1')"))
})

// Phase 2 — detail page shell, route, tabs, summary tab.

test('detail route is registered and list page links to it', () => {
  const app = read('../src/App.tsx')
  assert.ok(app.includes('path="/production/weekly-plan/:id"'))
  assert.ok(app.includes('WeeklyPlanDetailPage'))
  const list = read('../src/pages/production/WeeklyPlanListPage.tsx')
  assert.ok(list.includes('/production/weekly-plan/${plan.id}'))
})

test('detail page keeps preview tabs and exposes history-aware navigation', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const view = read('../src/lib/approvalReleaseView.ts')
  const navigation = page + view
  for (const tab of [
    'Ringkasan Kalkulasi',
    'Alokasi per Shift',
  ]) {
    assert.ok(navigation.includes(tab), `tab missing: ${tab}`)
  }
  assert.ok(!navigation.includes('Alokasi Harian'))
  assert.ok(!navigation.includes('Alokasi Part & Shift'))
  assert.ok(!navigation.includes("value: 'backlog'"))
  assert.ok(page.includes('getWeeklyPlanDetailTabs'))
  assert.ok(view.includes('Riwayat Alokasi'))
})

test('summary separates production prerequisites from queue scheduling state', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  const view = read('../src/lib/approvalReleaseView.ts')
  assert.ok(page.includes('backlogPcs'))
  assert.ok(page.includes('operationalReady'))
  assert.ok(page.includes('daysWithOverload'))
  assert.ok(page.includes('summarizeWeeklyPlanReadiness'))
  assert.ok(page.includes('Prasyarat produksi perlu ditinjau'))
  assert.ok(page.includes('getWeeklyPlanScheduleStatus'))
  assert.ok(view.includes('Draft tersimpan'))
  assert.ok(view.includes('Hasil hitung belum dikirim ke Antrean Assy'))
  assert.ok(view.includes('Sudah dijadwalkan'))
  assert.ok(!page.includes('Operasi Stage 4 masih terkunci'))
  // Old invariant checks removed: overproduction allowed, planned + backlog can exceed demand
})

test('summary tab computes totals from dailyAllocations with labeled units', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  for (const label of ['Total Demand (pcs)', 'Teralokasi (pcs)', 'Backlog (pcs)', 'Overtime (jam)', 'Spare (jam)']) {
    assert.ok(page.includes(label), `stat label missing: ${label}`)
  }
})

test('calculate action is admin-only and preview-only when gate is closed', () => {
  const page = read('../src/pages/production/WeeklyPlanDetailPage.tsx')
  assert.ok(page.includes("user?.role === 'admin'"))
  assert.ok(page.includes('calculateWeeklyPlan('))
  // persist call is guarded by STAGE4_PERSIST_ACTIVATED flag
  assert.ok(page.includes('STAGE4_PERSIST_ACTIVATED'))
  assert.ok(page.includes('handlePersist'))
})
