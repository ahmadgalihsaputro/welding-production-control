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
  })
  assert.equal(readPrintingSettings({ labelSize: 'bad' }).labelSize, '100x150')
})

test('maps label sizes to hundredths of an inch', () => {
  assert.deepEqual(paperSizeFor('100x150'), { width: 3937, height: 5906 })
  assert.deepEqual(paperSizeFor('80x100'), { width: 3150, height: 3937 })
  assert.deepEqual(paperSizeFor('60x80'), { width: 2362, height: 3150 })
})
