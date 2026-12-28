import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const apiSource = readFileSync(new URL('../src/lib/weeklyPlanApi.ts', import.meta.url), 'utf8')
const pageSource = readFileSync(new URL('../src/pages/production/WeeklyPlanListPage.tsx', import.meta.url), 'utf8')
const weeklyPlanApi = await import('../src/lib/weeklyPlanApi')
const deleteWeeklyPlan = Reflect.get(weeklyPlanApi, 'deleteWeeklyPlan') as
  | ((id: string) => Promise<void>)
  | undefined

test('deleteWeeklyPlan sends an encoded DELETE request', async () => {
  assert.equal(typeof deleteWeeklyPlan, 'function')

  const originalFetch = globalThis.fetch
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let requestedUrl = ''
  let requestedMethod = ''
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, removeItem: () => undefined, setItem: () => undefined },
  })
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input)
    requestedMethod = init?.method ?? ''
    return new Response(null, { status: 204 })
  }
  try {
    await deleteWeeklyPlan!('plan 1')
    assert.equal(requestedUrl, '/api/weekly-plan/plan%201')
    assert.equal(requestedMethod, 'DELETE')
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
    else Object.defineProperty(globalThis, 'localStorage', originalStorage)
  }
})

test('Admin rows expose permanent Hapus without a Batalkan button', () => {
  assert.match(apiSource, /export async function deleteWeeklyPlan/)
  assert.match(pageSource, /deleteWeeklyPlan/)
  assert.doesNotMatch(pageSource, /cancelWeeklyPlan|handleCancel|Batalkan|XCircle/)
  assert.match(pageSource, /\{isAdmin && \['draft', 'approved', 'cancelled'\]\.includes\(plan\.status\) && \([\s\S]*?onClick=\{\(\) => handleDelete\(plan\)\}/)
  assert.match(pageSource, /leftIcon=\{<Trash2 size=\{14\} \/>}/)
  const deleteButtonStart = pageSource.lastIndexOf('<Button', pageSource.indexOf('onClick={() => handleDelete(plan)}'))
  assert.match(pageSource.slice(deleteButtonStart, pageSource.indexOf('aria-label={`Hapus permanen', deleteButtonStart)), /loading=\{deleting === plan\.id\}/)
})

test('permanent-delete confirmation names plan and irreversible History removal', () => {
  const handler = pageSource.slice(pageSource.indexOf('const handleDelete'), pageSource.indexOf('const columns'))

  assert.match(handler, /title: 'Hapus permanen rencana'/)
  assert.match(handler, /message: `Hapus permanen \$\{plan\.planNumber\}\? Rencana, History, dan seluruh antrean ASSY terkait akan dihapus dan tidak dapat dipulihkan\.`/)
  assert.match(handler, /cancelLabel: 'Jangan hapus'/)
  assert.match(handler, /confirmLabel: 'Hapus permanen'/)
})

test('delete success shows notice and reloads; failure keeps list and shows error', () => {
  const handler = pageSource.slice(pageSource.indexOf('const handleDelete'), pageSource.indexOf('const columns'))
  const catchBody = handler.slice(handler.indexOf('} catch (deleteError)'), handler.indexOf('} finally'))

  assert.match(handler, /await deleteWeeklyPlan\(plan\.id\)/)
  assert.match(handler, /setNotice\(`Rencana \$\{plan\.planNumber\} berhasil dihapus\.`\)/)
  assert.match(handler, /await loadData\(\)/)
  assert.match(catchBody, /setError\(describeApiError\(deleteError, 'Gagal menghapus rencana\.'\)\)/)
  assert.doesNotMatch(catchBody, /loadData\(\)|setPlans\(/)
})
