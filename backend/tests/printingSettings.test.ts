import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPrintingSettings } from '../src/lib/printingSettings'
import { paperSizeFor } from '../src/lib/printSpool'

test('falls back to default printing settings', () => {
  assert.deepEqual(readPrintingSettings(null), {
    autoPrint: true,
    labelSize: '100x150',
    copies: 1,
    symbology: 'code128',
    dpi: '203',
    printMode: 'a4_4up',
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
  })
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
