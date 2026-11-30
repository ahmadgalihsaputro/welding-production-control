import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('../src/pages/production/CollectPlanPage.tsx')
const api = read('../src/lib/productionApi.ts')
const navigation = read('../src/data/navigation.ts')
const app = read('../src/App.tsx')

test('collect plan form exposes all required inputs', () => {
  for (const id of [
    'collect-plan-date',
    'collect-plan-delivery',
    'collect-plan-period',
    'collect-plan-shift',
    'collect-plan-line',
    'collect-plan-part',
    'collect-plan-pcs',
  ]) {
    assert.ok(page.includes(`id="${id}"`), `${id} input is missing`)
  }
})

test('collect plan preview uses backend master qty resolver', () => {
  assert.ok(api.includes('export interface CollectPlanPreview'))
  assert.ok(api.includes('export async function previewCollectPlan'))
  assert.ok(api.includes("api.post<CollectPlanPreview>('/production/collect-plans/preview'"))
  assert.ok(page.includes('previewCollectPlan('))
  assert.ok(page.includes('qtyPerKanbanMaster'))
  assert.ok(page.includes('planKanban'))
  assert.ok(!page.includes('Math.ceil('), 'frontend must not duplicate master qty calculation')
})

test('collect plan table renders API counters and status', () => {
  for (const field of [
    'planPcs',
    'planKanban',
    'scannedPcs',
    'scannedKanban',
    'remainingPcs',
    'remainingKanban',
    'overPcs',
    'overKanban',
    'status',
  ]) {
    assert.ok(page.includes(field), `${field} column is missing`)
  }
  assert.ok(page.includes('plan.planStatus'), 'API planStatus must be rendered')
  assert.ok(!page.includes('unplanned / non-active'), 'do not synthesize unplanned from status')
  assert.ok(page.includes('non-active'), 'fallback label must stay neutral')
})

test('recalculateKanban is sent only when plan qty input changes', () => {
  assert.ok(!page.includes('{ ...input, recalculateKanban: true }'), 'avoid unconditional qty snapshot rewrite')
  assert.ok(page.includes('...(qtyChanged ? { recalculateKanban: true } : {})'), 'flag stays conditional')
  assert.ok(page.includes('editingPlan.partNumber !== input.partNumber'))
  assert.ok(page.includes('editingPlan.planPcs !== input.planPcs'))
})

test('part number is locked for plans with scan history', () => {
  assert.ok(page.includes('hasScanHistory'))
  assert.ok(page.includes('disabled={hasScanHistory}'))
  assert.ok(page.includes('scannedPcs > 0'))
  assert.ok(page.includes('overPcs > 0'))
  assert.ok(page.includes('tidak dapat mengubah part number'))
})

test('collect plan page wires save, edit, close, cancel, delete', () => {
  for (const fn of [
    'listCollectPlans',
    'createCollectPlan',
    'updateCollectPlan',
    'deleteCollectPlan',
  ]) {
    assert.ok(page.includes(`${fn}(`), `${fn} is not used`)
  }
  for (const status of ['active', 'closed', 'cancelled']) {
    assert.ok(page.includes(`handleStatus(plan, '${status}')`), `${status} action is missing`)
  }
  assert.ok(page.includes('PageHeader'))
  assert.ok(page.includes('DataTable'))
  assert.ok(page.includes('Field'))
})

test('collect plan is navigable by admin and leader', () => {
  assert.ok(navigation.includes("label: 'Rencana Collect'"))
  assert.ok(navigation.includes("path: '/production/collect-plans'"))
  assert.ok(navigation.includes("roles: ['admin', 'leader']"))
  assert.ok(navigation.includes("'Rencana Collect': 'Collect Plan'"))
  assert.ok(app.includes("path=\"/production/collect-plans\""))
  assert.ok(app.includes('CollectPlanPage'))
})
