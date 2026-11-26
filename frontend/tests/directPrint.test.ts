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

test('label draws the new header and detail grid', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('ctx.drawImage(logo, 48, 48, 150, 75)'))
  assert.ok(source.includes("ctx.fillText('WPC'"))
  assert.ok(source.includes('ctx.drawImage(qrCanvas, safeLayout.qrX, safeLayout.qrY, safeLayout.qrSize, safeLayout.qrSize)'))
  for (const label of ['OPERATOR', 'SHIFT', 'LINE', 'ITEM', 'QUANTITY', 'STORE LOC']) {
    assert.ok(source.includes(label), `missing ${label}`)
  }
  assert.ok(source.includes('data.printedAt'))
  assert.ok(source.includes("'--:--'"))
  assert.ok(!source.includes('Next Process'))
  assert.ok(!source.includes('Status'))
})

test('label data accepts a printed time', () => {
  const source = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('printedAt?: string'))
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
  assert.ok(source.includes('createKanbanLabelPng(labelData, qrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
})

test('production spool follows the saved print mode', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("settings.printMode === 'a4_4up'"))
  assert.ok(source.includes('createA4SheetPng(labelData, qrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
  assert.ok(source.includes('createKanbanLabelPng(labelData, qrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
})

test('renderer applies editable label layout', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('layout: LabelLayout = DEFAULT_LABEL_LAYOUT'))
  assert.ok(source.includes('ctx.drawImage(qrCanvas, safeLayout.qrX, safeLayout.qrY, safeLayout.qrSize, safeLayout.qrSize)'))
  assert.ok(source.includes('letterSpacing'))
  assert.ok(source.includes('lineSpacing'))
  assert.ok(source.includes('fontPx('))
})

test('A4 sheet composes four copies of the saved label size', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('labelSize: LabelSize,'))
  assert.ok(source.includes('layout: LabelLayout = DEFAULT_LABEL_LAYOUT'))
  assert.ok(source.includes('createKanbanLabelPng(data, qrCanvas, labelSize, layout)'))
  assert.ok(!source.includes("createKanbanLabelPng(data, qrCanvas, 'a4_cell')"))
})

test('layout editor is admin or leader only and saves through printing settings', () => {
  const source = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("hasRole('admin', 'leader')"))
  assert.ok(source.includes("updateSetting('labelLayout'"))
  assert.ok(source.includes('onQrDrag={handleQrDrag}'))
})

test('layout inputs and drag funnel through the clamped layout patch helper', () => {
  const source = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('applyLayoutPatch(current.labelLayout, patch, labelHeightPx)'))
  assert.ok(source.includes('updateLayout({ qrX: x, qrY: y })'))
  for (const key of ['fontFamily', 'fontSize', 'letterSpacing', 'lineSpacing', 'qrSize']) {
    assert.match(source, new RegExp(`updateLayout\\(\\{\\s*${key}:`))
  }
})

test('test print uses the saved layout and size that match the saved preview', () => {
  const settingsSource = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  const queueSource = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(settingsSource.includes('createA4SheetPng(kanbanLabelData, testQrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
  assert.ok(settingsSource.includes('createKanbanLabelPng(kanbanLabelData, testQrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
  assert.ok(queueSource.includes('createA4SheetPng(labelData, qrCanvasRef.current, settings.labelSize, settings.labelLayout)'))
  assert.ok(queueSource.includes('settings.labelLayout'))
})

test('renderer clamps saved layouts before drawing', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('clampLabelLayout(layout, HEIGHT)'), 'saved layouts must be clamped, not only edited ones')
})

test('missing values print a clean em dash placeholder', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes("'—'"), 'placeholder must be a real em dash')
  assert.ok(!source.includes('\u00e2'), 'mojibake must not reach the label')
})

test('operator preview uses the saved layout that production spool uses', () => {
  const previewSource = readFileSync(
    new URL('../src/components/ui/KanbanLabelPreview.tsx', import.meta.url),
    'utf8',
  )
  const settingsSource = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  const queueSource = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(
    previewSource.includes('layout ?? fetched?.labelLayout ?? DEFAULT_LABEL_LAYOUT'),
    'fetched saved layout must drive previews without a pending layout',
  )
  assert.ok(settingsSource.includes('layout={current?.labelLayout}'))
  assert.ok(
    queueSource.includes('<KanbanLabelPreview data={labelData} />'),
    'production preview must not pass a pending layout override',
  )
  assert.ok(queueSource.includes('settings.labelLayout'))
})

test('label size dropdowns clamp the QR layout to the new label height', () => {
  const source = readFileSync(
    new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('const updateLabelSize ='), 'size changes must use a clamping helper')
  assert.ok(
    source.includes('clampLabelLayout(current.labelLayout, labelImageSize(newSize).height)'),
    'helper must clamp layout with the new label image height',
  )
  assert.ok(!source.includes("updateSetting('labelSize'"), 'dropdowns must not bypass the helper')
  const widthChange = source.match(/id="print-width"[\s\S]*?onChange=\{([^}]+)\}/)?.[1] ?? ''
  const heightChange = source.match(/id="print-height"[\s\S]*?onChange=\{([^}]+)\}/)?.[1] ?? ''
  assert.match(widthChange, /updateLabelSize\(composeLabelSize/)
  assert.match(heightChange, /updateLabelSize\(composeLabelSize/)
})

test('production print does not announce success before spooling', () => {
  const source = readFileSync(
    new URL('../src/pages/production/ProductionQueuePage.tsx', import.meta.url),
    'utf8',
  )
  assert.ok(!source.includes("t('berhasil dicetak'"))
})

test('label renderer accepts the HH:mm completion time mapped from production', () => {
  const source = readFileSync(
    new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('value.match(/^(\\d{1,2}):(\\d{2})$/)'))
})
