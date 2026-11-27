import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { createScanDedupe } = await import('../src/lib/scanDedupe.js')
const appShell = readFileSync(new URL('../src/components/layout/AppShell.tsx', import.meta.url), 'utf8')
const hook = readFileSync(new URL('../src/hooks/useGlobalScanReceiver.ts', import.meta.url), 'utf8')

test('same scan code is ignored inside the dedupe window', () => {
  const dedupe = createScanDedupe(1500, () => 1000)
  assert.equal(dedupe.shouldIgnore(' SCN-D5885F64|PN-1 '), false)
  assert.equal(dedupe.shouldIgnore('scn-d5885f64|pn-1'), true)
})

test('same code after the window and a different code are allowed', () => {
  let now = 1000
  const dedupe = createScanDedupe(1500, () => now)
  assert.equal(dedupe.shouldIgnore('PN-1'), false)
  now = 2500
  assert.equal(dedupe.shouldIgnore('PN-1'), false)
  assert.equal(dedupe.shouldIgnore('PN-2'), false)
})

test('AppShell mounts the global receiver and renders feedback without a new menu', () => {
  assert.ok(appShell.includes('useGlobalScanReceiver()'))
  assert.ok(appShell.includes('<Callout'))
  assert.ok(!appShell.includes('Scanner Input'))
})

test('receiver posts raw code and blocks duplicate submissions', () => {
  assert.ok(hook.includes('scanKanban({ code: raw })'))
  assert.ok(hook.includes('busyRef'))
  assert.ok(hook.includes('dedupe.shouldIgnore(raw)'))
  assert.ok(!hook.includes('pairingCode:'))
  assert.ok(!hook.includes('idempotencyKey:'))
})
