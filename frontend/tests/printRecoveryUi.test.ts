import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync(
  new URL('../src/pages/settings/PrintingPage.tsx', import.meta.url),
  'utf8',
)
const api = readFileSync(new URL('../src/lib/printingApi.ts', import.meta.url), 'utf8')

test('print recovery is admin-only and never offers an automatic reprint', () => {
  assert.ok(page.includes("{hasRole('admin') && ("))
  assert.ok(page.includes('Pemulihan cetak (Admin)'))
  assert.ok(page.includes('recoverQueuePrint('))
  assert.ok(!page.includes('Cetak Ulang'))
  assert.ok(!page.includes('Cetak ulang'))
})

test('print recovery requires a reason and both explicit outcomes', () => {
  assert.ok(page.includes("action: 'mark-failed' | 'confirm-printed'"))
  assert.ok(page.includes("handleRecovery(job, 'mark-failed')"))
  assert.ok(page.includes("handleRecovery(job, 'confirm-printed')"))
  assert.ok(page.includes('reason.length < 5'))
  assert.ok(api.includes("'/printing/print/recover'"))
  assert.ok(api.includes("'/production/queue/print-jobs'"))
})
