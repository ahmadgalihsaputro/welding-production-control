import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseKanbanBarcode } from '../src/lib/kanbanBarcode'

test('both kanban previews render the shared label component', () => {
  for (const path of [
    '../src/pages/settings/PrintingPage.tsx',
    '../src/pages/master/KanbanConfigPage.tsx',
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.ok(source.includes('<KanbanLabelPreview'), `${path} must use the shared component`)
    assert.ok(!source.includes('<QRCodeSVG'), `${path} must not keep inline label QR`)
  }
})

test('shared preview renders the same PNG that is spooled', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('createKanbanLabelPng'))
  assert.ok(source.includes('QRCodeCanvas'))
  assert.ok(source.includes('getPrintingSettings'))
  assert.ok(source.includes('value={kanbanQrValue(data)}'), 'QR must go through the shared payload helper')
  assert.ok(!source.includes('value={data.payload}'), 'QR must not bypass the shared payload helper')
  assert.ok(source.includes('kanban-label-preview__image'))
  assert.ok(source.includes('Kartu preview hanya untuk uji cetak'))
  assert.ok(!source.includes('QRCodeSVG'))
})

test('every label QR canvas encodes the full payload through the shared helper', () => {
  for (const path of [
    '../src/components/ui/KanbanLabelPreview.tsx',
    '../src/pages/settings/PrintingPage.tsx',
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.match(source, /<QRCodeCanvas ref=\{[^}]+\} value=\{kanbanQrValue\(/, `${path} must share the QR value helper`)
    assert.ok(
      !/<QRCodeCanvas[^>]*value=\{(?:data\.payload|kanbanLabelData\.payload|printedBox\.kanban)/.test(source),
      `${path} must not bypass the QR value helper`,
    )
  }
  const queuePage = readFileSync(new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url), 'utf8')
  assert.ok(queuePage.includes('QRCode.toCanvas(qrCanvas, kanbanQrValue(label)'), 'queue printing must use the shared QR value helper')
  const helper = readFileSync(new URL('../src/lib/kanbanLabelImage.ts', import.meta.url), 'utf8')
  const value = readFileSync(new URL('../src/lib/kanbanQr.ts', import.meta.url), 'utf8')
  assert.ok(helper.includes("export { kanbanQrValue }"), 'label helper must re-export the QR value helper')
  assert.ok(value.includes('data.partNumber'), 'QR value must be the part number')
  assert.ok(value.includes('trim().toUpperCase()'), 'QR value must be normalized')
})

test('preview payloads carry a generated kanbanId and stay preview-only', () => {
  const configPage = readFileSync(new URL('../src/pages/master/KanbanConfigPage.tsx', import.meta.url), 'utf8')
  const printingPage = readFileSync(new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url), 'utf8')
  const helper = readFileSync(new URL('../src/lib/kanbanLabelImage.ts', import.meta.url), 'utf8')
  assert.ok(helper.includes('export function createPreviewKanbanId()'))
  assert.ok((configPage.match(/kanbanId: createPreviewKanbanId\(\)/g) ?? []).length >= 2)
  assert.ok((printingPage.match(/kanbanId: createPreviewKanbanId\(\)/g) ?? []).length >= 1)
  assert.ok((configPage.match(/preview: true/g) ?? []).length >= 2)
  assert.ok(printingPage.includes('preview: true'))
})

test('barcode guard rejects any preview key regardless of value', () => {
  const valid = {
    version: 1,
    kanbanId: '4f2b8a1c-9d3e-4a7b-8c10-2e6f5a4d9b31',
    partNumber: 'P-1',
    line: 'A1',
    qty: 40,
    operator: 'Operator',
    shift: 1,
    model: 'M-1',
    storeLocation: 'STORE',
    kanbanType: 'KD',
    partType: 'Assy',
    process: 'WELD',
    nextProcess: 'PAINT',
  }
  assert.ok(parseKanbanBarcode(JSON.stringify(valid)))
  for (const preview of [true, false, 'true', null]) {
    assert.equal(parseKanbanBarcode(JSON.stringify({ ...valid, preview })), null)
  }
})

test('production label uses the server-issued payload without a client kanbanId', () => {
  const source = readFileSync(new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url), 'utf8')
  assert.ok(source.includes('const queueLabel = await getQueueLabel(item.id)'))
  const production = readFileSync(new URL('../../backend/src/modules/production/production.ts', import.meta.url), 'utf8')
  assert.ok(production.includes('payload: item.partNumber'))
  assert.ok(!source.includes('kanbanId:'))
  const guard = readFileSync(new URL('../src/lib/kanbanBarcode.ts', import.meta.url), 'utf8')
  assert.ok(guard.includes("typeof value.kanbanId !== 'string'"))
})

test('preview follows the saved label size after settings change', () => {
  const preview = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  const settingsPage = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(preview.includes('labelSize?: LabelSize'))
  assert.ok(preview.includes('effectiveSize'))
  assert.ok(settingsPage.includes('labelSize={current?.labelSize}'))
  assert.ok(settingsPage.includes('printMode={current?.printMode}'))
})

test('preview falls back to the fetched saved layout when no pending layout prop exists', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('labelLayout: LabelLayout'), 'fetched settings must include saved layout')
  assert.ok(source.includes('value.labelLayout'), 'fetch must store the saved layout')
  assert.ok(
    source.includes('layout ?? fetched?.labelLayout ?? DEFAULT_LABEL_LAYOUT'),
    'explicit pending layout must win, then saved layout, then default',
  )
})

test('QR drag starts only on pointer down and ends on every release path', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('useRef'), 'component must track drag state in a ref')
  assert.ok(source.includes('draggingRef.current = true'))
  assert.ok(source.includes('if (!onQrDrag || !draggingRef.current) return'))
  assert.ok(source.includes('draggingRef.current = false'))
  for (const handler of [
    'onPointerUp={handlePointerUp}',
    'onPointerCancel={handlePointerCancel}',
    'onLostPointerCapture={handleLostPointerCapture}',
  ]) {
    assert.ok(source.includes(handler), `${handler} must clear drag state`)
  }
})

test('preview shows one physical-size label for the active mode', () => {
  const preview = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  const css = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  )
  assert.ok(preview.includes('printMode?: PrintMode'))
  assert.ok(preview.includes('LABEL_PHYSICAL_MM[media]'))
  assert.ok(preview.includes('width: `${physical.width}mm`'))
  assert.ok(preview.includes('height: `${physical.height}mm`'))
  assert.ok(preview.includes('Preview satu label ukuran akhir'))
  const imageBlock = css.match(/\.kanban-label-preview__image\s*\{[^}]*\}/)?.[0] ?? ''
  assert.ok(!/width:\s*100%/.test(imageBlock))
})

test('preview shows one label at the final label size, never an A4 cell', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes("'a4_cell'"))
  assert.ok(source.includes("media: LabelMedia = effectiveSize ?? '100x150'"))
  assert.ok(source.includes('physical.width}mm'))
  assert.ok(source.includes('onQrDrag'))
  assert.ok(source.includes('setPointerCapture(event.pointerId)'))
})

test('spooled PNG uses the redesigned header and detail fields', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('ctx.drawImage(logo, 48, 48, 150, 75)'))
  assert.ok(source.includes("ctx.fillText('WPC'"))
  assert.ok(!source.includes('Status'))
})

test('Kanban form preview uses the shared label instead of inline markup', () => {
  const source = readFileSync(
    new URL('../src/pages/master/KanbanConfigPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes('kanban-config-preview__label'), 'inline label markup must be removed')
  assert.ok(!source.includes('WPC · KANBAN'), 'inline header must be removed')
  assert.ok(
    (source.match(/<KanbanLabelPreview/g) ?? []).length >= 2,
    'form preview and saved preview must both use the shared component',
  )
})

test('preview scales one label to screen size without paper padding', () => {
  const source = readFileSync(
    new URL('../src/styles/pages.css', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('max-width: 280px'))
  const component = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(component.includes('kanban-label-preview__image'))
})

test('settings preview fills the logged-in operator and current time', () => {
  const source = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('operator: user?.name'))
  assert.ok(source.includes('printedAt: new Date().toISOString()'))
})

test('queue label uses the time it is sent to print', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('printedAt: new Date().toISOString()'))
})

test('preview never composes a four-up A4 sheet', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes('createA4SheetPng'))
})
