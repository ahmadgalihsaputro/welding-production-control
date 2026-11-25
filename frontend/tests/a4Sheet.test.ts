import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/lib/kanbanLabelImage.ts', import.meta.url),
  'utf8',
)

test('A4 sheet holds four identical labels', () => {
  assert.ok(source.includes('export async function createA4SheetPng('))
  assert.ok(source.includes('createKanbanLabelPng(data, qrCanvas, labelSize, layout)'))
  assert.ok(source.includes('canvas.width = 1800'))
  assert.ok(source.includes('canvas.height = 2546'))
  for (const coords of ['0, 0, 900, 1273', '900, 0, 900, 1273', '0, 1273, 900, 1273', '900, 1273, 900, 1273']) {
    assert.ok(source.includes(`ctx.drawImage(labelImage, ${coords})`), coords)
  }
  assert.ok(!source.includes("createKanbanLabelPng(data, qrCanvas, 'a4_cell')"))
})
