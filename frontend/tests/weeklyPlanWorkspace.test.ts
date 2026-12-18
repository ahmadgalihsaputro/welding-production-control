import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const list = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
const form = readFileSync(new URL('../src/pages/production/WeeklyPlanFormPage.tsx', import.meta.url), 'utf8')
const detail = readFileSync(new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url), 'utf8')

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
  assert.match(form, /distributionErrors/)
  assert.match(form, /validateDistribution/)
  assert.match(form, /Preview Distribusi/)
})

test('preview keeps full boxes as default, exposes partial-box opt-in, and scopes responsive result cards', () => {
  const styles = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8')
  assert.match(detail, /useState\(false\)/)
  assert.match(detail, /Izinkan partial box/)
  assert.match(detail, /allowPartialBoxes \}/)
  assert.match(detail, /Full boxes/)
  assert.match(detail, /Partial boxes/)
  assert.match(detail, /weekly-plan-result-grid/)
  assert.match(styles, /\.weekly-plan-result-grid[\s\S]*repeat\(3, minmax\(0, 1fr\)\)/)
  assert.match(styles, /max-width: 900px[\s\S]*weekly-plan-result-grid[\s\S]*repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(styles, /max-width: 560px[\s\S]*weekly-plan-result-grid[\s\S]*minmax\(0, 1fr\)/)
})

test('detail uses WPP identity, collect, allocation, backlog, controls and history tabs', () => {
  for (const label of ['Qty Collect', 'Ringkasan Kalkulasi', 'Alokasi Harian', 'Alokasi Part & Shift', 'Backlog', 'Data Tersimpan', 'Persetujuan Overload', 'Rilis Produksi', 'History']) {
    assert.match(detail, new RegExp(`label: '${label}'`))
  }
  assert.match(detail, /title=\{plan \? plan\.planNumber/)
  assert.match(detail, /plan\.cancelledByName/)
  assert.match(detail, /plan\.cancelledAt/)
})