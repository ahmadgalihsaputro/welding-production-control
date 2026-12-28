import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { getWeeklyPlanHistory } from '../src/lib/weeklyPlanApi'
import {
  formatWeeklyPlanHistoryChange,
  formatWeeklyPlanHistorySummary,
  formatWeeklyPlanHistoryTime,
} from '../src/lib/weeklyPlanHistoryView'

const detail = readFileSync(new URL('../src/pages/production/WeeklyPlanDetailPage.tsx', import.meta.url), 'utf8')
const viewPath = new URL('../src/lib/weeklyPlanHistoryView.ts', import.meta.url)
assert.ok(existsSync(viewPath))

test('history API requests the selected page and returns its response', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let requestedUrl = ''
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, removeItem: () => undefined, setItem: () => undefined },
  })
  globalThis.fetch = async (input) => {
    requestedUrl = String(input)
    return new Response(JSON.stringify({ items: [], page: 2, take: 10, total: 0 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    assert.deepEqual(await getWeeklyPlanHistory('plan 1', 2, 10), {
      items: [],
      page: 2,
      take: 10,
      total: 0,
    })
    assert.equal(requestedUrl, '/api/weekly-plan/plan%201/history?page=2&take=10')
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
    else Object.defineProperty(globalThis, 'localStorage', originalStorage)
  }
})

test('history diff preserves null versus zero and timestamps use Jakarta time', () => {
  assert.equal(
    formatWeeklyPlanHistoryChange({
      field: 'lines.PN-1.days.2026-12-21.customerCollectQty',
      before: null,
      after: 0,
    }),
    'PN-1 · Qty Collect Sen, 21 Des 2026: — → 0 pcs',
  )
  assert.equal(
    formatWeeklyPlanHistoryChange({ field: 'notes', before: null, after: 'Catatan baru' }),
    'Catatan: — → Catatan baru',
  )
  assert.equal(formatWeeklyPlanHistoryTime('2026-12-20T23:30:00.000Z'), '21 Des 2026, 06.30')
})

test('cancel-queue-items history summary reads shift, counts, and reason', () => {
  assert.equal(
    formatWeeklyPlanHistorySummary({
      targetShift: 2,
      mode: 'all',
      reason: 'Sisa belum dicetak',
      cancelledCount: 2,
      cancelledItemIds: 'q1,q2',
      preservedCount: 1,
      preservedItems: 'q3:Antrean sudah dicetak.',
    }),
    'Shift: Shift 2 · Mode: Semua sisa belum tercetak · Alasan: Sisa belum dicetak · '
      + 'Item dibatalkan: 2 item · ID dibatalkan: q1,q2 · Item dipertahankan: 1 item · '
      + 'Detail dipertahankan: q3:Antrean sudah dicetak.',
  )
  assert.equal(
    formatWeeklyPlanHistorySummary({ targetShift: 1, mode: 'selected', reason: null, cancelledCount: 1, preservedCount: 0 }),
    'Shift: Shift 1 · Mode: Item terpilih · Alasan: — · Item dibatalkan: 1 item · Item dipertahankan: 0 item',
  )
  assert.match(detail, /'cancel-queue-items': 'Antrean dibatalkan sebagian'/)
})

test('Admin history tab loads on activation and exposes retry and paging states', () => {
  assert.match(detail, /manualActivation/)
  assert.match(detail, /getWeeklyPlanHistory/)
  assert.match(detail, /historyLoading/)
  assert.match(detail, /historyError/)
  assert.match(detail, /setHistoryPage/)
  assert.match(detail, /Coba lagi/)
  assert.match(detail, /Belum ada riwayat perubahan/)
  assert.match(detail, /aria-label="Navigasi riwayat rencana"/)
  assert.match(detail, /aria-live="polite">Halaman/)
  assert.match(detail, /if \(!id \|\| !isAdmin \|\| visibleTab !== 'history'\)/)
})
