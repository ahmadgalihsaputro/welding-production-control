import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../../src/modules/report/report.ts', import.meta.url), 'utf8')

test('transaction reversal route is registered for admin only', () => {
  assert.ok(source.includes("router.post('/transactions/:id/reverse', requireRole('admin')"))
  assert.ok(source.includes('reverseLedgerTransaction'))
})

test('the old hard-delete route no longer deletes ledger rows', () => {
  assert.ok(source.includes("router.delete('/transactions/:id'"))
  assert.ok(source.includes('sudah dinonaktifkan'))
  assert.ok(!source.includes('deleteLedgerTransaction'))
  assert.ok(!source.includes('ledgerEntry.delete'))
})
