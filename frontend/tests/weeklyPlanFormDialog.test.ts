import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { togglePageSelection } from '../src/lib/weeklyPlanGrid'

const source = readFileSync(new URL('../src/pages/production/WeeklyPlanFormPage.tsx', import.meta.url), 'utf8')
const formStateSource = readFileSync(new URL('../src/lib/weeklyPlanFormState.ts', import.meta.url), 'utf8')
const pageStyles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')

test('weekly plan form uses centered FormDialog and keeps save/cancel actions together', () => {
  assert.match(source, /<FormDialog\s+open\s+onClose=\{handleCancel\}/)
  assert.match(source, /className="form-dialog--wide"/)
  assert.match(source, /<div className="form-actions">[\s\S]*?Batal[\s\S]*?Buat Rencana[\s\S]*?<\/div>/)
  assert.match(source, /if \(!canSave\)/)
})

test('weekly plan form uses weekly total input per PN with auto distribution', () => {
  assert.match(source, /weeklyTotalQty/)
  assert.match(source, /distributeDays\(/)
  assert.match(source, /distributedDays/)
  assert.match(source, /handleWeeklyQtyChange/)
  assert.match(source, /Total Order Mingguan/)
})

test('weekly plan form permits weekly totals not divisible by workday count', () => {
  assert.doesNotMatch(source, /total % collectDates\.length/)
  assert.doesNotMatch(source, /tidak habis dibagi/)
})

test('weekly plan picker supports bulk selection and 50-row pagination', () => {
  assert.match(source, /togglePageSelection/)
  assert.match(source, /pageSize\s*=\s*50/)
  assert.match(source, /Pilih semua/)
  assert.match(source, /selectedPartNumbers/)
})

test('weekly plan picker labels its process field and keeps filters responsive', () => {
  assert.match(source, /placeholder="Cari PN atau proses"/)
  assert.match(source, /<th>Proses<\/th>/)
  assert.match(source, /weekly-plan-picker-toolbar/)
  assert.match(source, /className="table-wrap weekly-plan-picker-results" role="region" aria-label="Hasil pencarian part" tabIndex=\{0\}/)
  assert.match(pageStyles, /\.weekly-plan-picker-toolbar/)
})

test('picker selection survives the 50-plus-3 pagination boundary', () => {
  const candidates = Array.from({ length: 53 }, (_, index) => `PN-${index + 1}`)
  let selected = togglePageSelection(new Set(), candidates.slice(0, 50), true)
  selected = togglePageSelection(selected, candidates.slice(50), true)
  assert.equal(selected.size, 53)
  selected = togglePageSelection(selected, candidates.slice(0, 50), false)
  assert.deepEqual([...selected], ['PN-51', 'PN-52', 'PN-53'])
})

test('weekly plan picker loads validated Assy mappings across lines and keeps saved snapshot rows editable', () => {
  assert.match(source, /listParts\(\{ type: 'Assy', status: 'active' \}\)/)
  assert.match(source, /listWorkAreas\(\)/)
  assert.match(source, /area\.line === part\.line && area\.type === part\.type && area\.process === part\.process/)
  assert.match(source, /pickerLine === 'all' \|\| p\.line === pickerLine/)
  assert.match(source, /loadWeeklyPlanFormSnapshot\(id, getWeeklyPlan, getProductionCalendar, partsRef\.current\)/)
  assert.match(formStateSource, /productionLine: line\.line/)
  assert.match(formStateSource, /packaging: line\.qtyPerKanban/)
  assert.match(formStateSource, /masterDataStatus: line\.masterDataStatus/)
  assert.match(formStateSource, /masterDataIssues: line\.masterDataIssues \?\? \[\]/)
})

test('weekly plan create route adds /new and keeps /create alias', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(app, /path="\/production\/weekly-plan\/new"[^>]*WeeklyPlanFormPage/)
  assert.match(app, /path="\/production\/weekly-plan\/create"[^>]*WeeklyPlanFormPage/)
})
