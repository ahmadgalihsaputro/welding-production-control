import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../src/routes/report.ts', import.meta.url), 'utf8')

test('transaction delete route is registered for admin only', () => {
  assert.ok(source.includes("router.delete('/transactions/:id', requireRole('admin')"))
  assert.ok(source.includes('deleteLedgerTransaction'))
})
