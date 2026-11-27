import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync(
  new URL('../src/pages/reports/TransactionReportPage.tsx', import.meta.url),
  'utf8',
)

const api = readFileSync(new URL('../src/lib/inventoryApi.ts', import.meta.url), 'utf8')

test('deleteLedgerEntry calls the admin delete endpoint', () => {
  assert.ok(api.includes('export function deleteLedgerEntry'))
  assert.ok(api.includes("api.delete<"))
  assert.ok(api.includes('/report/transactions/${encodeURIComponent(id)}'))
})

test('transaction report reads live ledger', () => {
  assert.ok(page.includes('listLedger()'))
  assert.ok(page.includes('LedgerEntryRecord'))
  assert.ok(!page.includes("from '../../data/mock'"))
})

test('transaction report exposes delete only to admin', () => {
  assert.ok(page.includes('useAuth'))
  assert.ok(page.includes("user?.role === 'admin'"))
  assert.ok(page.includes('deleteLedgerEntry'))
})

test('delete confirmation uses a native modal dialog', () => {
  assert.ok(page.includes('<dialog'))
  assert.ok(page.includes('className="confirm-dialog"'))
  assert.ok(page.includes('showModal()'))
  assert.ok(page.includes('aria-labelledby'))
  assert.ok(page.includes('autoFocus'))
  assert.ok(!page.includes('role="dialog"'))
  assert.ok(!page.includes('aria-modal'))
})

test('delete confirmation blocks concurrent submissions', () => {
  assert.ok(page.includes('busyRef.current'))
  assert.ok(page.includes('disabled={busy}'))
  assert.ok(!page.includes('busyId'))
})
