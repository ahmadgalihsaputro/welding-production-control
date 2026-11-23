import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('production print sends PNG to the local spooler instead of window.print', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('createKanbanLabelPng'))
  assert.ok(source.includes('spoolKanbanLabel'))
  assert.ok(source.includes('RICOH MP C4504'))
  assert.ok(source.includes('EPSON L360 Series'))
  assert.ok(!source.includes('window.print()'))
})

test('printing api posts to the backend spool endpoint', () => {
  const source = readFileSync(
    new URL('../src/lib/printingApi.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("api.post<{ ok: boolean }>('/printing/spool'"))
})

test('legacy print CSS rules are removed', () => {
  const source = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes('.kanban-print-label'))
  assert.ok(!source.includes('@media print'))
  assert.ok(!source.includes('printing-kanban'))
})

test('PNG label puts the logo on the right and matches the preview operator fallback', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(
    /drawImage\(logo,\s*WIDTH -/.test(source),
    'logo must be positioned from the right edge',
  )
  assert.ok(source.includes('data.operator?.trim() ? data.operator : data.line'))
})

test('production print does not announce success before spooling', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes("t('berhasil dicetak'"))
})
