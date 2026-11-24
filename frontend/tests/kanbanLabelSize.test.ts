import assert from 'node:assert/strict'
import { test } from 'node:test'
import { centerOffsetPx, composeLabelSize, LABEL_IMAGE_SIZES, LABEL_PHYSICAL_MM, labelImageSize } from '../src/lib/kanbanLabelSize'

test('label PNG aspect follows paper size', () => {
  assert.deepEqual(LABEL_IMAGE_SIZES['100x150'], { width: 900, height: 1350 })
  assert.deepEqual(LABEL_IMAGE_SIZES['80x100'], { width: 900, height: 1125 })
  assert.deepEqual(LABEL_IMAGE_SIZES['60x80'], { width: 900, height: 1200 })
  assert.deepEqual(LABEL_IMAGE_SIZES['a4_cell'], { width: 900, height: 1273 })
  assert.deepEqual(labelImageSize('60x80'), { width: 900, height: 1200 })
})

test('A4 cell has its physical size in millimetres', () => {
  assert.deepEqual(LABEL_PHYSICAL_MM['a4_cell'], { width: 105, height: 148.5 })
  assert.deepEqual(LABEL_PHYSICAL_MM['100x150'], { width: 100, height: 150 })
})

test('derives thermal image and physical size from label string', () => {
  assert.deepEqual(labelImageSize('58x80'), { width: 900, height: 1241 })
  assert.deepEqual(labelImageSize('100x130'), { width: 900, height: 1170 })
  assert.deepEqual(labelImageSize('110x140'), { width: 900, height: 1145 })
  assert.deepEqual(LABEL_PHYSICAL_MM['58x80'], { width: 58, height: 80 })
  assert.deepEqual(LABEL_PHYSICAL_MM['a4_cell'], { width: 105, height: 148.5 })
})

test('composes one labelSize string from separate dropdowns', () => {
  assert.equal(composeLabelSize(110, 80), '110x80')
  assert.equal(composeLabelSize(58, 140), '58x140')
})

test('centers scaled label content horizontally', () => {
  assert.equal(centerOffsetPx(900, 1), 0)
  const shortLabelScale = 455 / 830
  const offset = centerOffsetPx(900, shortLabelScale)
  assert.ok(Math.abs(offset - 203.3132530120482) < 0.0001, `unexpected offset ${offset}`)
})
