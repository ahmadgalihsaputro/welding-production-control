import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
  'utf8',
)

test('settings page exposes a leader-only test print action', () => {
  assert.ok(source.includes('useAuth'))
  assert.ok(source.includes("hasRole('leader')"))
  assert.ok(source.includes('Uji cetak'))
  assert.ok(source.includes('Uji cetak memakai akun leader'))
  assert.ok(source.includes('QRCodeCanvas'))
})

test('test print spools the saved settings to the selected device', () => {
  assert.ok(source.includes('createKanbanLabelPng(kanbanLabelData'))
  assert.ok(source.includes('settings.labelSize'))
  assert.ok(source.includes('spoolKanbanLabel(printer.id'))
  assert.ok(source.includes('printer.windowsPrinterName'))
  assert.ok(source.includes('sizeLabel[settings.labelSize]'))
  assert.ok(source.includes('settings.copies'))
})

test('test print button is disabled for offline printers', () => {
  assert.ok(source.includes("printer.status !== 'online'"))
})
