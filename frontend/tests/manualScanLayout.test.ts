import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(
  new URL('../src/pages/material/SupplierQueuePage.tsx', import.meta.url),
  'utf8',
)

test('manual scan form aligns columns and spans the action row', () => {
  assert.ok(
    source.includes("className=\"form-grid\" style={{ alignItems: 'start' }}"),
    'form fields must not stretch to different hint heights',
  )
  assert.ok(
    source.includes("className=\"form-actions\" style={{ gridColumn: '1 / -1' }}"),
    'the action row must span both columns',
  )
})
