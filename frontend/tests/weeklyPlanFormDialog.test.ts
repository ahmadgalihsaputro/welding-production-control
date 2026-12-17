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

test('weekly plan form loads and saves explicit daily quantities without redistributing edits', () => {
  assert.match(source, /dayQuantities/)
  assert.match(source, /days:\s*collectDates\.map/)
  assert.match(source, /line\.days\.map/)
  assert.doesNotMatch(source, /distributeDays\(line\.customerCollectQty/)
})

test('weekly plan grid confirms destructive date changes and validates paste atomically', () => {
  assert.match(source, /window\.confirm/)
  assert.match(source, /validateCollectPaste/)
  assert.match(source, /onPaste/)
  assert.match(source, /onKeyDown/)
})

test('weekly plan quantity grid keeps column headers visible while scrolling', () => {
  assert.match(source, /className="weekly-plan-qty-grid"/)
  assert.match(pageStyles, /\.weekly-plan-qty-grid \.data-table thead th\s*\{[^}]*position:\s*sticky/s)
  assert.match(pageStyles, /\.weekly-plan-qty-grid\s*\{[^}]*max-block-size/s)
})

test('weekly plan picker supports bulk selection and 50-row pagination', () => {
  assert.match(source, /togglePageSelection/)
  assert.match(source, /pageSize\s*=\s*50/)
  assert.match(source, /Pilih semua/)
  assert.match(source, /selectedPartNumbers/)
})

test('weekly plan create route adds /new and keeps /create alias', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(app, /path="\/production\/weekly-plan\/new"[^>]*WeeklyPlanFormPage/)
  assert.match(app, /path="\/production\/weekly-plan\/create"[^>]*WeeklyPlanFormPage/)
})
