import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/pages/production/WeeklyPlanFormPage.tsx', import.meta.url), 'utf8')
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

test('weekly plan form validates distribution remainder and shows errors', () => {
  assert.match(source, /distributionErrors/)
  assert.match(source, /tidak habis dibagi/)
  assert.match(source, /validateDistribution/)
  assert.match(source, /hasDistributionErrors/)
})

test('weekly plan picker supports bulk selection and 50-row pagination', () => {
  assert.match(source, /togglePageSelection/)
  assert.match(source, /pageSize\s*=\s*50/)
  assert.match(source, /Pilih semua/)
  assert.match(source, /selectedPartNumbers/)
})

test('weekly plan picker loads validated Assy mappings across lines and keeps saved snapshot rows editable', () => {
  assert.match(source, /listParts\(\{ type: 'Assy', status: 'active' \}\)/)
  assert.match(source, /listWorkAreas\(\)/)
  assert.match(source, /area\.line === part\.line && area\.type === part\.type && area\.process === part\.process/)
  assert.match(source, /pickerLine === 'all' \|\| p\.line === pickerLine/)
  assert.match(source, /productionLine: line\.line/)
  assert.match(source, /packaging: line\.qtyPerKanban/)
  assert.match(source, /masterDataStatus: line\.masterDataStatus/)
  assert.match(source, /masterDataIssues: line\.masterDataIssues \?\? \[\]/)
})

test('weekly plan create route adds /new and keeps /create alias', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(app, /path="\/production\/weekly-plan\/new"[^>]*WeeklyPlanFormPage/)
  assert.match(app, /path="\/production\/weekly-plan\/create"[^>]*WeeklyPlanFormPage/)
})