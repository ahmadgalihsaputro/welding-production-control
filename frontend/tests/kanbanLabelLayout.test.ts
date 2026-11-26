import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyLayoutPatch,
  cellRowY,
  clampLabelLayout,
  detailFooterY,
  DEFAULT_LABEL_LAYOUT,
  dragToQrPosition,
  fontPx,
} from '../src/lib/kanbanLabelLayout'

test('new default places a small QR on the right', () => {
  assert.equal(DEFAULT_LABEL_LAYOUT.qrX, 640)
  assert.equal(DEFAULT_LABEL_LAYOUT.qrY, 60)
  assert.equal(DEFAULT_LABEL_LAYOUT.qrSize, 200)
})

test('clamps layout into label bounds', () => {
  const result = clampLabelLayout(
    { ...DEFAULT_LABEL_LAYOUT, qrX: 900, qrY: 2000, qrSize: 900, fontSize: 999 },
    1350,
  )
  assert.equal(result.qrX, 300)
  assert.equal(result.qrY, 750)
  assert.equal(result.qrSize, 600)
  assert.equal(result.fontSize, 64)
})

test('clamps to lower bounds without mutating input', () => {
  const layout = {
    ...DEFAULT_LABEL_LAYOUT,
    qrX: -20,
    qrY: -10,
    qrSize: 10,
    fontSize: 1,
    letterSpacing: -9,
    lineSpacing: 2,
  }
  const result = clampLabelLayout(layout, 1200)
  assert.deepEqual(result, {
    ...layout,
    qrX: 0,
    qrY: 0,
    qrSize: 80,
    fontSize: 14,
    letterSpacing: -2,
    lineSpacing: 30,
  })
  assert.equal(layout.qrX, -20)
})

test('layout patch clamps QR back inside bounds when QR size grows', () => {
  const current = {
    ...DEFAULT_LABEL_LAYOUT,
    qrX: 480,
    qrY: 390,
    qrSize: 380,
  }
  const result = applyLayoutPatch(current, { qrSize: 600 }, 900)

  assert.equal(result.qrSize, 600)
  assert.equal(result.qrX, 300)
  assert.equal(result.qrY, 300)
  assert.equal(current.qrX, 480)
  assert.equal(current.qrY, 390)
})

test('maps drag position from preview pixels to reference pixels', () => {
  const result = dragToQrPosition({
    clientX: 290,
    clientY: 240,
    rectLeft: 100,
    rectTop: 50,
    rectWidth: 900,
    rectHeight: 1350,
    qrSize: 380,
    labelWidthPx: 900,
    labelHeightPx: 1350,
  })
  assert.equal(result.qrX, 0)
  assert.equal(result.qrY, 0)
})

test('scales drag from a smaller preview into reference pixels', () => {
  const result = dragToQrPosition({
    clientX: 145,
    clientY: 320,
    rectLeft: 100,
    rectTop: 50,
    rectWidth: 450,
    rectHeight: 675,
    qrSize: 380,
    labelWidthPx: 900,
    labelHeightPx: 1350,
  })
  assert.equal(result.qrX, -100)
  assert.equal(result.qrY, 350)
})

test('left and right detail cells share one row baseline', () => {
  assert.equal(cellRowY(0, 320, 74), 320)
  assert.equal(cellRowY(1, 320, 74), 320)
  assert.equal(cellRowY(2, 320, 74), 394)
  assert.equal(cellRowY(3, 320, 74), 394)
  assert.equal(cellRowY(4, 320, 74), 468)
  assert.equal(cellRowY(5, 320, 74), 468)
})

test('print time sits one row below the last detail value', () => {
  const lastLabelY = cellRowY(5, 320, 74)
  const lastValueY = lastLabelY + Math.round(74 * 0.55)
  assert.equal(detailFooterY(320, 74, 6) - lastValueY, 74)
  assert.equal(detailFooterY(320, 74, 6), 583)
})

test('scales font from the 28px base and rounds to two decimals', () => {
  assert.equal(fontPx(40, 28), 40)
  assert.equal(fontPx(40, 56), 80)
  assert.equal(fontPx(22, 14), 11)
  assert.equal(fontPx(54, 30), 57.86)
})
