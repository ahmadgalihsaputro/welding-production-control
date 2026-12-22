import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const prodSource = readFileSync(new URL('../../src/modules/production/production.ts', import.meta.url), 'utf8')
const printSource = readFileSync(new URL('../../src/modules/printing/printing.ts', import.meta.url), 'utf8')
const schema = readFileSync(new URL('../../prisma/schema.prisma', import.meta.url), 'utf8')

test('legacy label-print route is disabled so only the spool endpoint records print jobs', () => {
  const block = prodSource.slice(prodSource.indexOf("'/queue/:id/label-print'"), prodSource.indexOf("const updateQueueSchema"))
  assert.ok(block.includes("requireRole('leader')"), 'old label-print stub must require leader role')
  assert.ok(block.includes('res.status(410)'), 'old route must not claim a label was printed')
  assert.ok(!block.includes('queuePrintJob.create'))
})

test('queue label fetch route allows operators via authorizePrint', () => {
  const block = prodSource.slice(prodSource.indexOf("'/queue/:id/label'"), prodSource.indexOf("'/queue/:id/label-print'"))
  assert.ok(block.includes('authorizePrint('), 'label fetch must call authorizePrint')
  assert.ok(block.includes('req.user!.effectiveShift'), 'label fetch must enforce the effective shift')
  assert.ok(block.includes("requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin')"), 'label fetch must allow operators and admin')
})

test('queue label QR carries only the part number', () => {
  const block = prodSource.slice(prodSource.indexOf('async function buildQueueLabel'), prodSource.indexOf("'/queue/:id/label'"))
  assert.ok(block.includes('payload: item.partNumber'), 'queue label must not mint a production kanban identity')
  assert.ok(block.includes('shift: item.sourceShift'), 'queue label must show the work/scan shift')
})

test('print job history table is additive', () => {
  assert.ok(schema.includes('model QueuePrintJob'), 'QueuePrintJob must exist')
  assert.ok(schema.includes('@@index([queueItemId])'), 'print jobs must be queryable per queue item')
  assert.ok(schema.includes('idempotencyKey String?  @unique'), 'print requests must be idempotent')
  assert.ok(schema.includes('labelQuantity   Int'), 'idempotency must bind the request to its Kanban quantity')
  assert.ok(schema.includes('spoolStatus    String'), 'print job status must be persisted')
})

test('buildQueueLabel uses fallback helpers for quantity and storeLocation', () => {
  const block = prodSource.slice(prodSource.indexOf('async function buildQueueLabel'), prodSource.indexOf("'/queue/:id/label'"))
  assert.ok(block.includes('getKanbanQuantity'), 'must use getKanbanQuantity fallback')
  assert.ok(block.includes('getStoreLocation'), 'must use getStoreLocation fallback')
})

test('spool route uses fallback helpers for quantity and storeLocation', () => {
  const block = printSource.slice(printSource.indexOf("router.post('/spool'"), printSource.indexOf("const testPrintSchema"))
  assert.ok(block.includes('getKanbanQuantity'), 'spool must use getKanbanQuantity fallback')
  assert.ok(block.includes('getStoreLocation'), 'spool must use getStoreLocation fallback')
})

test('spool authorizes before creating any QueuePrintJob so denied requests write no history', () => {
  const block = printSource.slice(printSource.indexOf("router.post('/spool'"), printSource.indexOf("const testPrintSchema"))
  const authorizeAt = block.indexOf('authorizePrint(')
  const txAt = block.indexOf('prisma.$transaction(')
  assert.ok(authorizeAt !== -1, 'spool must call authorizePrint')
  assert.ok(txAt !== -1, 'spool must run reservation transaction')
  assert.ok(authorizeAt < txAt, 'authorizePrint must run before transaction that creates QueuePrintJob')
})

test('spool event mapping propagates the original queue type (no ternary collapsing Supplier)', () => {
  const block = printSource.slice(printSource.indexOf('publishQueueEvent({'), printSource.indexOf('return res.json({ ok: true, job: completed })'))
  assert.ok(
    block.includes('queueType: queueEventCategory(queueItem.type)'),
    'event must propagate original queue type',
  )
  assert.ok(!block.includes('queueItem.type ==='), 'must not use ternary that collapses types')
})

test('kanbanConfig helpers export fallback functions', () => {
  const helperSource = readFileSync(new URL('../../src/shared/kanbanConfig.ts', import.meta.url), 'utf8')
  assert.ok(helperSource.includes('export async function getKanbanQuantity'), 'getKanbanQuantity must be exported')
  assert.ok(helperSource.includes('export async function getStoreLocation'), 'getStoreLocation must be exported')
  assert.ok(helperSource.includes('getKanbanConfigWithFallback'), 'combined helper must exist')
})

test('schema has ProductionPart.packaging and StockItem.packaging/location for fallback', () => {
  assert.ok(schema.includes('model ProductionPart {') && schema.includes('packaging   Int?'), 'ProductionPart.packaging must be nullable int')
  assert.ok(schema.includes('model StockItem {') && schema.includes('packaging   Int         @default(1)'), 'StockItem.packaging must default 1')
  assert.ok(schema.includes('model StockItem {') && schema.includes('location    String'), 'StockItem.location must exist')
})
