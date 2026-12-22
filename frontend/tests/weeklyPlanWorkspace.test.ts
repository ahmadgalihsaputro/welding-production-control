import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
const form = readFileSync(new URL('../src/pages/production/WeeklyPlanFormPage.tsx', import.meta.url), 'utf8')
const detail = readFileSync(new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url), 'utf8')
const tabs = readFileSync(new URL('../src/components/ui/Tabs.tsx', import.meta.url), 'utf8')
const releaseView = readFileSync(new URL('../src/lib/approvalReleaseView.ts', import.meta.url), 'utf8')
const shiftCardsPath = new URL('../src/pages/production/WeeklyPlanShiftCards.tsx', import.meta.url)
const shiftCards = existsSync(shiftCardsPath) ? readFileSync(shiftCardsPath, 'utf8') : ''

test('shift cards expose accessible date tabs, panel, and allocation columns', () => {
  assert.match(shiftCards, /export function WeeklyPlanShiftCards/)
  assert.match(shiftCards, /role="tablist"/)
  assert.match(shiftCards, /role="tab"/)
  assert.match(shiftCards, /aria-selected=\{activeDate === date\}/)
  assert.match(shiftCards, /role="tabpanel"/)
  assert.match(shiftCards, /Shift \{shift\}/)
  for (const heading of ['Part Number', 'Pcs', 'Kanban', 'Total jam']) {
    assert.ok(shiftCards.includes(heading), `missing ${heading} column`)
  }
  assert.match(shiftCards, /\.totalMinutes/)
})

test('eligible operator API requests one encoded plan-scoped response', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const response = {
    items: [{ partNumber: 'PN-1', operators: [{ id: 'user-1', name: 'Operator One' }] }],
  }
  let requestedUrl = ''
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, removeItem: () => undefined, setItem: () => undefined },
  })
  globalThis.fetch = async (input) => {
    requestedUrl = String(input)
    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const { getWeeklyPlanEligibleOperators } = await import('../src/lib/weeklyPlanApi')
    assert.equal(typeof getWeeklyPlanEligibleOperators, 'function')
    assert.deepEqual(await getWeeklyPlanEligibleOperators('plan 1'), response)
    assert.equal(requestedUrl, '/api/weekly-plan/plan%201/eligible-operators')
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
    else Object.defineProperty(globalThis, 'localStorage', originalStorage)
  }
})

test('PN skill disclosure stays lazy, admin-only, retryable, and honest about qualification', () => {
  assert.match(shiftCards, /<details/)
  assert.match(shiftCards, /if \(event\.currentTarget\.open\) onLoadEligibleOperators\(\)/)
  assert.match(shiftCards, /Belum ada User Skill untuk PN ini/)
  assert.match(shiftCards, /role="alert"/)
  assert.match(shiftCards, /Kualifikasi saja, bukan jadwal tugas atau kapasitas/)
  assert.doesNotMatch(shiftCards, /employeeId|email|phone/)
  assert.match(detail, /getWeeklyPlanEligibleOperators/)
  assert.match(detail, /eligibleOperatorsLoadedPlanRef/)
  assert.match(detail, /if \(!id \|\| !isAdmin/)
  assert.match(detail, /Coba lagi/)
})

test('main tabs support roving keyboard navigation and keep active panel labelled', async () => {
  const { getTabValueForKey } = await import('../src/components/ui/Tabs')
  assert.equal(typeof getTabValueForKey, 'function')
  const items = [
    { value: 'collect', label: 'Qty Collect' },
    { value: 'summary', label: 'Ringkasan' },
    { value: 'history', label: 'History' },
  ]
  assert.equal(getTabValueForKey(items, 'collect', 'ArrowLeft'), 'history')
  assert.equal(getTabValueForKey(items, 'collect', 'ArrowRight'), 'summary')
  assert.equal(getTabValueForKey(items, 'summary', 'Home'), 'collect')
  assert.equal(getTabValueForKey(items, 'summary', 'End'), 'history')
  assert.equal(getTabValueForKey(items, 'summary', 'ArrowDown'), null)
  assert.equal(getTabValueForKey([], 'summary', 'Home'), null)
  assert.match(tabs, /tabIndex=\{item\.value === focusedValue \? 0 : -1\}/)
  assert.match(tabs, /getTabValueForKey\(items, focusedValue, event\.key\)/)
  assert.match(detail, /id="weekly-plan-detail-panel"[\s\S]*role="tabpanel"[\s\S]*aria-labelledby=\{`weekly-plan-detail-tab-\$\{visibleTab\}`\}/)
})

test('shift date tabs show compact labels and retain complete accessible dates', async () => {
  const { formatShiftTabDate } = await import('../src/pages/production/WeeklyPlanShiftCards')
  assert.equal(typeof formatShiftTabDate, 'function')
  assert.equal(formatShiftTabDate('2026-12-21'), 'Sen 21/12')
  assert.match(shiftCards, /aria-label=\{formatDateIndo\(date\)\}/)
})

test('shift card filters rows case-insensitively without changing line subtotal', () => {
  assert.match(shiftCards, /useState/)
  assert.match(shiftCards, /onKeyDown/)
  assert.match(shiftCards, /toLowerCase\(\)/)
  assert.match(shiftCards, /\.rows\.filter/)
  assert.match(shiftCards, /line\.totalMinutes/)
  assert.match(shiftCards, /if \(view\.source === 'none'\) return 'Belum dihitung'/)
  assert.match(shiftCards, /Hari non-kerja/)
  assert.match(shiftCards, /Tidak ada hasil pencarian/)
})

test('weekly plan list keeps identity, status, and actions visible on narrow screens', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.ok(/className="page weekly-plan-workspace weekly-plan-workspace--list"/.test(list))
  assert.ok(/\.weekly-plan-workspace--list[\s\S]*\.data-table[\s\S]*nth-child\(8\)/.test(styles))
  assert.ok(/\.weekly-plan-workspace--list[\s\S]*nth-child\(2\)[\s\S]*nth-child\(6\)/.test(styles))
  assert.match(styles, /\.weekly-plan-workspace--list \.action-buttons \.btn\s*\{[^}]*min-inline-size:\s*44px[^}]*min-block-size:\s*44px/)
})

test('shift cards only use two columns when their tables fit', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.match(styles, /\.weekly-plan-shift-grid\s*\{[^}]*repeat\(auto-fit,\s*minmax\(min\(100%,\s*520px\),\s*1fr\)\)/)
  assert.match(styles, /\.weekly-plan-shift-grid\s*\{[^}]*align-items:\s*start/)
  assert.match(styles, /@media \(max-width: 560px\)[\s\S]*\.weekly-plan-overview\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/)
  assert.match(styles, /\.weekly-plan-overview \.stat-card\s*\{[^}]*min-height:\s*0[^}]*padding:\s*10px/)
})

test('narrow shift tables keep part context visible during horizontal scroll', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.match(styles, /\.weekly-plan-shift-table th:first-child,\s*\.weekly-plan-shift-table td:first-child\s*\{[^}]*position:\s*sticky[^}]*inset-inline-start:\s*0/)
})

test('User Skill disclosure summary keeps a visible pointer and touch target', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.match(styles, /\.weekly-plan-user-skill\s*>\s*summary\s*\{[^}]*min-block-size:\s*44px[^}]*cursor:\s*pointer/)
})

test('weekly plan keyboard focus scrolls below the sticky topbar', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.match(styles, /\.weekly-plan-workspace :focus-visible\s*\{[^}]*scroll-margin-block-start:\s*132px/)
})

test('plan list searches on server and shows identity, line count, part count, demand and created date', () => {
  assert.match(list, /listWeeklyPlans\(\{[\s\S]*search:/)
  assert.match(list, /Jumlah Line/)
  assert.match(list, /Jumlah PN/)
  assert.match(list, /Total Demand/)
  assert.match(list, /Tanggal Dibuat/)
  assert.match(list, /navigate\(`\/production\/weekly-plan\/\$\{plan\.id\}`\)/)
})

test('form uses weekly total input per PN with auto distribution preview', () => {
  assert.match(form, /weeklyTotalQty/)
  assert.match(form, /distributeDays\(/)
  assert.match(form, /distributedDays/)
  assert.match(form, /handleWeeklyQtyChange/)
  assert.match(form, /Total Order Mingguan/)
  assert.doesNotMatch(form, /total % collectDates\.length/)
  assert.match(form, /Pembagian Qty Collect per Hari/)
  assert.match(form, /formatNumber\(d\.customerCollectQty\)\}<\/strong> pcs/)
  assert.doesNotMatch(form, /Kanban\/hari|half-up|Final kalkulasi pakai rasio shift/)
})

test('plan number is read-only when editing an existing plan', () => {
  assert.match(form, /id="planNumber"[\s\S]*readOnly=\{isEdit\}/)
})

test('unavailable scheduling gate blocks create instead of falling back to draft', () => {
  const canSave = form.slice(form.indexOf('const canSave'), form.indexOf('const handleSave'))
  assert.match(canSave, /!operationsStatusError/)
  assert.match(form, /Status penjadwalan tidak tersedia\. Simpan dinonaktifkan/)
})

test('gate-enabled non-pilot and mixed plans remain saveable as drafts', () => {
  const canSave = form.slice(form.indexOf('const canSave'), form.indexOf('const handleSave'))
  const availableParts = form.slice(form.indexOf('const availableParts'), form.indexOf('const processes'))
  assert.doesNotMatch(availableParts, /operationsEnabled/)
  assert.doesNotMatch(canSave, /lines\.every\(\(line\) => line\.productionLine === 'Robot G'\)/)
  assert.match(form, /const currentInputIsPilot = !isEdit && lines\.length > 0 &&\s+lines\.every\(\(line\) => line\.productionLine === 'Robot G' && line\.part\?\.type === 'Assy'\)/)
  assert.match(form, /getWeeklyPlanCreateMode\(createRequestRef\.current, currentInputIsPilot, operationsEnabled\)/)
  assert.match(form, /const shouldScheduleCreate = !isEdit && createMode === 'scheduled'/)
  assert.match(form, /if \(shouldScheduleCreate\)/)
  assert.match(form, /result = await createWeeklyPlan\(input\)/)
})

test('preview keeps full boxes and scopes responsive result cards', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.doesNotMatch(detail, /Izinkan partial box|allowPartialBoxes/)
  assert.match(detail, /Full boxes/)
  assert.doesNotMatch(detail, /label="Partial boxes"/)
  assert.match(detail, /className="stat-grid"/)
  assert.match(styles, /\.stat-grid[\s\S]*repeat\(3, minmax\(0, 1fr\)\)/)
  assert.match(styles, /max-width: 900px[\s\S]*\.stat-grid[\s\S]*repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(styles, /max-width: 560px[\s\S]*\.stat-grid[\s\S]*minmax\(0, 1fr\)/)
  assert.match(styles, /\.weekly-plan-shift-grid[\s\S]*repeat\(auto-fit, minmax\(min\(100%, 520px\), 1fr\)\)/)
})

test('shift content constrains nested grid panels to available width', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.match(styles, /\.weekly-plan-shift-content\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/)
})

test('detail uses WPP identity, collect, shift allocation, and history tabs', () => {
  const navigation = detail + releaseView
  for (const label of ['Qty Collect', 'Ringkasan Kalkulasi', 'Alokasi per Shift', 'History']) {
    assert.ok(navigation.includes(`label: '${label}'`), `tab missing: ${label}`)
  }
  assert.ok(!/label: '(Alokasi Harian|Alokasi Part & Shift|Backlog)'/.test(releaseView))
  assert.ok(/getWeeklyPlanDetailTabs\(\s*stage4OperationsEnabled/.test(detail))
  assert.ok(detail.includes('title={plan ? plan.planNumber'))
  assert.ok(detail.includes('plan.cancelledByName'))
  assert.ok(detail.includes('plan.cancelledAt'))
})

test('shift allocation replaces old panels and shows backlog only when positive', () => {
  assert.ok(detail.includes('buildWeeklyShiftView(activePlanLines, released ? null : result)'))
  assert.ok(!/activeTab === '(harian|backlog)'/.test(detail))
  assert.ok(!/Ringkasan Mingguan|Per Line \(Agregat Mingguan\)/.test(detail))
  assert.ok(/totals\.backlogPcs > 0 && \([\s\S]*label="Backlog \(pcs\)"/.test(detail))
  assert.ok(/totals\.backlogPcs > 0[\s\S]*Belum teralokasi/.test(detail))
  assert.ok(/runOneShotPreview\(false/.test(detail))
})

test('allocation preview describes top-up capacity and per-part packaging honestly', () => {
  assert.match(detail, /Unit yang tidak muat kapasitas menjadi backlog/)
  assert.equal([...detail.matchAll(/title="Dampak pembulatan packaging"/g)].length, 1)
  assert.match(detail, /Kanban \(packaging per PN\)/)
  assert.match(detail, /find\(\(pl\) => pl\.partNumber === line\.partNumber\)\?\.qtyPerKanban/)
  assert.match(detail, /line\.s1Pcs/)
  assert.match(detail, /line\.s2Pcs/)
  assert.doesNotMatch(detail, /Kanban \(qty\/kanban: \{plan\?\.lines\[0\]/)
})

test('readiness and system-gate callouts announce status politely', () => {
  const callout = readFileSync(new URL('../src/components/ui/Callout.tsx', import.meta.url), 'utf8')
  assert.match(detail, /Callout tone="warning" role="status" title="Prasyarat produksi perlu ditinjau"/)
  assert.match(detail, /getWeeklyPlanScheduleStatus/)
  assert.match(detail, /Callout tone=\{scheduleStatus\.tone\} role="status" title=\{scheduleStatus\.title\}/)
  assert.doesNotMatch(detail, /Operasi Stage 4 masih terkunci/)
  assert.match(callout, /role\?: 'status' \| 'alert'/)
  assert.match(callout, /role=\{role \?\? \(tone === 'danger' \? 'alert' : undefined\)\}/)
})

test('scheduled pilot edits stay gated and appear as ready in plan views', async () => {
  const { canEditWeeklyPlan } = await import('../src/lib/approvalReleaseView')
  assert.equal(typeof canEditWeeklyPlan, 'function')
  if (!canEditWeeklyPlan) return
  assert.equal(canEditWeeklyPlan('draft', true, false, false), true)
  assert.equal(canEditWeeklyPlan('approved', true, true, true), true)
  assert.equal(canEditWeeklyPlan('approved', true, true, false), false)
  assert.equal(canEditWeeklyPlan('approved', true, false, true), false)
  assert.equal(canEditWeeklyPlan('approved', false, true, true), false)
  assert.match(list, /getWeeklyPlanOperationsStatus/)
  assert.match(detail, /getWeeklyPlanOperationsStatus/)
  assert.match(detail, /Siap \/ Terjadwal/)
  assert.match(detail, /Edit Jadwal/)
})

test('released pilot summary shows saved shift allocation and backlog instead of preview prompt', () => {
  const summaryStart = detail.indexOf("{visibleTab === 'ringkasan'")
  const shiftTabStart = detail.indexOf("{visibleTab === 'part'", summaryStart)
  const summary = detail.slice(summaryStart, shiftTabStart)

  assert.match(summary, /!result && !released/)
  assert.match(summary, /released && hasSavedAllocation && plan/)
  assert.match(summary, /buildWeeklyShiftView\(activePlanLines, null\)/)
  assert.match(summary, /WeeklyPlanShiftCards/)
  assert.match(summary, /savedTotals\.plannedPcs/)
  assert.match(summary, /savedTotals\.backlogPcs/)
  assert.doesNotMatch(summary, /!result && released && hasSavedAllocation/)
  assert.match(detail, /const stage4OperationsEnabled = !released &&/)
  assert.match(detail, /buildWeeklyShiftView\(activePlanLines, null\)/)
  assert.match(detail, /buildWeeklyShiftView\(activePlanLines, released \? null : result\)/)
})
