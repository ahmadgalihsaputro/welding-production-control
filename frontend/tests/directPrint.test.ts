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
  assert.ok(!source.includes('window.print()'))
})

test('production queue uses registered online printers', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes('ALLOWED_PRINTERS'), 'hardcoded printer list must be removed')
  assert.ok(source.includes('listRegisteredPrinters'), 'queue must load printers available to operators')
  assert.ok(source.includes('selectedPrinter.windowsPrinterName'))
  assert.ok(source.includes('value={printerItem.id}'), 'select must use the device id as value')
})

test('printing api posts printerId to the backend spool endpoint', () => {
  const source = readFileSync(
    new URL('../src/lib/printingApi.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("api.post<{ ok: boolean }>('/printing/spool', { printerId, pngBase64 })"))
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

test('label PNG keeps top safe inset and centers scaled content', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  const inset = source.match(/const SAFE_TOP_PX = (\d+)/)
  assert.ok(inset, 'renderer must define a top safe inset')
  assert.ok(Number(inset[1]) >= 120, 'inset must exceed the Epson 120 px clip')
  assert.ok(source.includes('ctx.translate(centerOffsetPx(WIDTH, scale), SAFE_TOP_PX)'))
})

test('scales label content when paper is short', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('const BOTTOM_SAFE_PX = 40'))
  assert.ok(source.includes('const CONTENT_BOTTOM_PX = 830'))
  assert.ok(source.includes('Math.min(1,'))
  assert.ok(source.includes('ctx.scale(scale, scale)'))
})

test('label PNG renderer accepts the saved label size', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("import { centerOffsetPx, labelImageSize, type LabelMedia } from './kanbanLabelSize'"))
  assert.ok(source.includes('media: LabelMedia = \'100x150\''))
  assert.ok(source.includes('labelImageSize(media)'))
})

test('production spool uses the saved label size', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("import { getPrintingSettings } from '../../lib/settingsApi'"))
  assert.ok(source.includes('createKanbanLabelPng(labelData, qrCanvasRef.current, settings.labelSize)'))
})

test('production spool follows the saved print mode', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("settings.printMode === 'a4_4up'"))
  assert.ok(source.includes('createA4SheetPng(labelData, qrCanvasRef.current)'))
  assert.ok(source.includes('createKanbanLabelPng(labelData, qrCanvasRef.current, settings.labelSize)'))
})

test('production print does not announce success before spooling', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes("t('berhasil dicetak'"))
})
