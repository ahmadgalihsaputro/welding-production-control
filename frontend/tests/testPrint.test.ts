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
  assert.ok(source.includes('id="print-width"'))
  assert.ok(source.includes('id="print-height"'))
  assert.ok(source.includes('LABEL_WIDTH_OPTIONS'))
  assert.ok(source.includes('LABEL_HEIGHT_OPTIONS'))
  assert.ok(source.includes('composeLabelSize(Number(event.target.value), heightValue)'))
  assert.ok(source.includes('composeLabelSize(widthValue, Number(event.target.value))'))
  assert.ok(source.includes('settings.copies'))
})

test('test print is blocked until pending edits are saved', () => {
  assert.ok(source.includes('|| !!pending'))
  assert.ok(source.includes('Preview menampilkan perubahan yang belum disimpan'))
  assert.ok(source.includes('!settings || pending'))
})

test('legacy size components stay selectable', () => {
  assert.ok(source.includes('new Set('))
})

test('settings exposes the print mode select', () => {
  assert.ok(source.includes('id="print-mode"'))
  assert.ok(source.includes('value="a4_4up">A4 · 4 label per lembar'))
  assert.ok(source.includes('value="thermal_single">Thermal · 1 label'))
  assert.ok(source.includes("current?.printMode ?? 'a4_4up'"))
})

test('test print uses the saved mode and saved sheet count', () => {
  assert.ok(source.includes("settings.printMode === 'a4_4up'"))
  assert.ok(source.includes('createA4SheetPng(kanbanLabelData'))
  assert.ok(source.includes('4 label per lembar'))
  assert.ok(source.includes('settings.copies'))
  assert.ok(source.includes('spoolKanbanLabel(printer.id'))
})

test('notices do not clear newer notices with stale timers', () => {
  assert.ok(source.includes('noticeTimerRef'))
  assert.ok(source.includes('window.clearTimeout(noticeTimerRef.current)'))
  assert.ok(source.includes('showNotice('))
  assert.ok(source.includes('clearNotice('))
  assert.ok(!source.includes("window.setTimeout(() => setNotice(''), 3000)"))
})

test('printer action buttons have a spaced wrapper', () => {
  assert.ok(source.includes('<div className="device-card__actions">'))
  const css = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  ).replace(/\r\n/g, '\n')
  assert.ok(css.includes('.device-card__actions'))
  assert.ok(css.includes('.device-card__actions {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;'))
})

test('printer card pins action buttons to a common baseline', () => {
  const css = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  ).replace(/\r\n/g, '\n')
  assert.ok(css.includes('.device-card {\n  display: flex;\n  flex-direction: column;'))
  assert.ok(css.includes('.device-card__actions {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  margin-top: auto;\n  padding-top: 10px;'))
})

test('test print button is disabled for offline printers', () => {
  assert.ok(source.includes("printer.status !== 'online'"))
})
