import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LABEL_IMAGE_SIZES, labelImageSize } from '../src/lib/kanbanLabelSize'

test('label PNG aspect follows paper size', () => {
  assert.deepEqual(LABEL_IMAGE_SIZES, {
    '100x150': { width: 900, height: 1350 },
    '80x100': { width: 900, height: 1125 },
    '60x80': { width: 900, height: 1200 },
  })
  assert.deepEqual(labelImageSize('60x80'), { width: 900, height: 1200 })
})
