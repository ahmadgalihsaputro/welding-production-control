import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync(
  new URL('../src/pages/reports/TransactionReportPage.tsx', import.meta.url),
  'utf8',
)

const api = readFileSync(new URL('../src/lib/inventoryApi.ts', import.meta.url), 'utf8')

test('reverseLedgerEntry posts a reason to the admin reversal endpoint', () => {
  assert.ok(api.includes('export function reverseLedgerEntry'))
  assert.ok(api.includes('api.post<'))
  assert.ok(api.includes('/report/transactions/${encodeURIComponent(id)}/reverse'))
  assert.ok(api.includes('{ reason }'))
  assert.ok(!api.includes('deleteLedgerEntry'))
})

test('transaction report reads live ledger', () => {
  assert.ok(page.includes('listLedger()'))
  assert.ok(page.includes('LedgerEntryRecord'))
  assert.ok(!page.includes("from '../../data/mock'"))
})

test('transaction report exposes correction only to admin', () => {
  assert.ok(page.includes('useAuth'))
  assert.ok(page.includes("user?.role === 'admin'"))
  assert.ok(page.includes('reverseLedgerEntry'))
  assert.ok(!page.includes('deleteLedgerEntry'))
})

test('correction requires a reason and never promises a physical delete', () => {
  assert.ok(page.includes('reason.trim().length < 3'))
  assert.ok(page.includes('tidak dihapus'))
  assert.ok(page.includes('Reversal'))
})

test('correction confirmation uses a native modal dialog', () => {
  assert.ok(page.includes('<dialog'))
  assert.ok(page.includes('className="confirm-dialog"'))
  assert.ok(page.includes('showModal()'))
  assert.ok(page.includes('aria-labelledby'))
  assert.ok(page.includes('autoFocus'))
  assert.ok(!page.includes('role="dialog"'))
  assert.ok(!page.includes('aria-modal'))
})

test('correction confirmation blocks concurrent submissions', () => {
  assert.ok(page.includes('busyRef.current'))
  assert.ok(page.includes('disabled={busy}'))
  assert.ok(!page.includes('busyId'))
})
