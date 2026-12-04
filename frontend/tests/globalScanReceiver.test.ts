import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { createScanDedupe } = await import('../src/lib/scanDedupe.js')
const { describeScanError } = await import('../src/lib/scanFeedback.js')
const appShell = readFileSync(new URL('../src/components/layout/AppShell.tsx', import.meta.url), 'utf8')
const hook = readFileSync(new URL('../src/hooks/useGlobalScanReceiver.ts', import.meta.url), 'utf8')

class StatusError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

test('dedupe ignores duplicates inside the accepted window only', () => {
  let now = 1000
  const dedupe = createScanDedupe(1500, () => now)
  assert.equal(dedupe.shouldIgnore(' SCN-D5885F64|PN-1 '), false)
  assert.equal(dedupe.shouldIgnore('scn-d5885f64|pn-1'), true)
  now = 2400
  assert.equal(dedupe.shouldIgnore('SCN-D5885F64|PN-1'), true)
  now = 2500
  assert.equal(dedupe.shouldIgnore('SCN-D5885F64|PN-1'), false)
})

test('same code after the window and a different code are allowed', () => {
  let now = 1000
  const dedupe = createScanDedupe(1500, () => now)
  assert.equal(dedupe.shouldIgnore('PN-1'), false)
  now = 2500
  assert.equal(dedupe.shouldIgnore('PN-1'), false)
  assert.equal(dedupe.shouldIgnore('PN-2'), false)
})

test('AppShell keeps only scan error feedback; scan success lives in the Bell', () => {
  assert.ok(appShell.includes('useGlobalScanReceiver()'))
  assert.ok(appShell.includes('clearFeedback'))
  assert.ok(appShell.includes("feedback?.tone === 'danger'"))
  assert.ok(!appShell.includes('useToast()'))
  assert.ok(!appShell.includes('wpc:scan-notification'))
  assert.ok(!appShell.includes("'assertive'"))
  assert.ok(!appShell.includes('Scanner Input'))
})

test('receiver posts raw code, snapshots input, and allows concurrent scans', () => {
  assert.ok(hook.includes("scanKanban({ code: raw, source: 'hid', idempotencyKey })"))
  assert.ok(!hook.includes('busyRef'))
  assert.ok(!hook.includes('createScanDedupe'))
  assert.ok(hook.includes('captureInputSnapshot(document.activeElement)'))
  assert.ok(hook.includes('if (committed) snapshotRef.current?.restore()'))
  assert.ok(hook.includes('describeScanError(error, fallback)'))
  assert.ok(!hook.includes('pairingCode:'))
  assert.ok(hook.includes('idempotencyKey'))
})

test('scan feedback keeps backend 403 detail and uses fallback otherwise', () => {
  const detail = 'Scanner SCN-INVALID99 belum terdaftar atau tidak online di Device Management.'
  assert.equal(describeScanError(new StatusError(detail, 403), 'Scan kanban gagal disimpan.'), detail)
  assert.equal(
    describeScanError(new StatusError('server down', 500), 'Scan kanban gagal disimpan.'),
    'Scan kanban gagal disimpan.',
  )
})
