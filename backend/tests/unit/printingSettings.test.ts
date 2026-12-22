import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultLabelLayout, readPrintingSettings } from '../../src/shared/printingSettings'
import { paperSizeFor } from '../../src/modules/printing/printSpool'

test('default label layout uses a small QR on the right', () => {
  assert.deepEqual(defaultLabelLayout, {
    qrX: 640,
    qrY: 60,
    qrSize: 200,
    fontFamily: 'sans-serif',
    fontSize: 28,
    letterSpacing: 0,
    lineSpacing: 74,
  })
})

test('falls back to default printing settings', () => {
  assert.deepEqual(readPrintingSettings(null), {
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'code128',
    dpi: '203',
    printMode: 'a4_4up',
    labelLayout: defaultLabelLayout,
  })
  assert.equal(readPrintingSettings({ labelSize: 'bad' }).labelSize, '100x150')
})

test('keeps saved values when printMode is absent', () => {
  assert.deepEqual(readPrintingSettings({
    autoPrint: false,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
  }), {
    autoPrint: false,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
    labelLayout: defaultLabelLayout,
  })
})

test('old printing settings get default label layout without losing saved values', () => {
  const result = readPrintingSettings({
    autoPrint: true,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
  })
  assert.deepEqual(result.labelLayout, defaultLabelLayout)
  assert.equal(result.labelSize, '60x80')
  assert.equal(result.copies, 2)
})

test('legacy default layout migrates to the new label design', () => {
  const result = readPrintingSettings({
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
    labelLayout: {
      qrX: 480,
      qrY: 390,
      qrSize: 380,
      fontFamily: 'sans-serif',
      fontSize: 28,
      letterSpacing: 0,
      lineSpacing: 74,
    },
  })
  assert.deepEqual(result.labelLayout, defaultLabelLayout)
})

test('custom saved layout survives the legacy migration', () => {
  const result = readPrintingSettings({
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
    labelLayout: {
      qrX: 480,
      qrY: 390,
      qrSize: 380,
      fontFamily: 'sans-serif',
      fontSize: 30,
      letterSpacing: 0,
      lineSpacing: 74,
    },
  })
  assert.equal(result.labelLayout.qrX, 480)
  assert.equal(result.labelLayout.fontSize, 30)
})

test('saved label layout is kept and clamped to allowed values', () => {
  const result = readPrintingSettings({
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
    labelLayout: {
      qrX: 500,
      qrY: 400,
      qrSize: 300,
      fontFamily: 'monospace',
      fontSize: 32,
      letterSpacing: 2,
      lineSpacing: 80,
    },
  })
  assert.equal(result.labelLayout.qrSize, 300)
  assert.equal(result.labelLayout.fontFamily, 'monospace')
})

test('out-of-range qrY for a short label falls back safely', () => {
  const result = readPrintingSettings({
    autoPrint: false,
    labelSize: '60x80',
    copies: 2,
    symbology: 'qr',
    dpi: '203',
    printMode: 'thermal_single',
    labelLayout: { ...defaultLabelLayout, qrY: 1300 },
  })
  assert.deepEqual(result.labelLayout, defaultLabelLayout)
  assert.equal(result.labelSize, '100x150')
})

test('qrY limit follows the label aspect ratio, not a fixed width', () => {
  const base = {
    autoPrint: true,
    labelSize: '110x80',
    copies: 1,
    symbology: 'qr',
    dpi: '203',
    printMode: 'a4_4up',
  }
  const inRange = readPrintingSettings({
    ...base,
    labelLayout: { ...defaultLabelLayout, qrY: 600 },
  })
  assert.equal(inRange.labelLayout.qrY, 600)
  const tooLow = readPrintingSettings({
    ...base,
    labelLayout: { ...defaultLabelLayout, qrY: 700 },
  })
  assert.equal(tooLow.labelSize, '100x150')
})

test('fallback label layout is not shared between calls', () => {
  const first = readPrintingSettings(null)
  const second = readPrintingSettings(null)
  assert.notEqual(first.labelLayout, second.labelLayout)
  first.labelLayout.qrX = 123
  assert.equal(second.labelLayout.qrX, defaultLabelLayout.qrX)
  assert.equal(defaultLabelLayout.qrX, 640)
})

test('maps label sizes to hundredths of an inch', () => {
  assert.deepEqual(paperSizeFor('100x150'), { width: 394, height: 591 })
  assert.deepEqual(paperSizeFor('80x100'), { width: 315, height: 394 })
  assert.deepEqual(paperSizeFor('60x80'), { width: 236, height: 315 })
})

test('accepts thermal size components and rejects out-of-range values', () => {
  const defaults = {
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'code128',
    dpi: '203',
    printMode: 'a4_4up',
  }
  const accepted = ['58x80', '100x130', '110x140', '60x100', '100x150', '80x100', '60x80']
  const rejected = ['57x80', '58x70', '120x140']

  for (const labelSize of accepted) {
    assert.equal(readPrintingSettings({ ...defaults, labelSize }).labelSize, labelSize)
  }
  for (const labelSize of rejected) {
    assert.equal(readPrintingSettings({ ...defaults, labelSize }).labelSize, '100x150')
  }
})
