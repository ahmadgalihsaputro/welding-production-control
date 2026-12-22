import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'


const { canonicalKanbanPayload, resolveKanbanScanCode, selectKanbanCode } = await import('../../src/shared/scan.js')
const { prisma } = await import('../../src/shared/prisma.js')

const part = { partNumber: 'P-1', line: 'A1', type: 'Assy', process: 'WELD' }
const store = 'STORE'
const config = { storeLocation: store, kanbanType: 'KD', nextProcess: 'PAINT' }
const kanbanId = '4f2b8a1c-9d3e-4a7b-8c10-2e6f5a4d9b31'
const canonical = JSON.stringify({
  version: 1,
  kanbanId,
  partNumber: 'P-1',
  line: 'A1',
  qty: 40,
  operator: 'Scan Operator',
  shift: 1,
  model: 'M-1',
  storeLocation: store,
  kanbanType: 'KD',
  partType: 'Assy',
  process: 'WELD',
  nextProcess: 'PAINT',
})
const usedCanonical = canonical.replace('Scan Operator', 'Print Operator')

function legacyBox() {
  return {
    id: 'b-legacy',
    kanban: JSON.stringify({
      version: 1,
      partNumber: 'p-1',
      line: 'A1',
      qty: 40,
      operator: 'Old Operator',
      shift: 1,
      model: 'm-1',
      storeLocation: store,
      kanbanType: 'KD',
      partType: 'Assy',
      process: 'WELD',
      nextProcess: 'PAINT',
    }),
  }
}

function box(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b-1',
    kanban: JSON.stringify({
      version: 1,
      kanbanId,
      partNumber: 'p-1',
      line: 'A1',
      qty: 40,
      operator: ' Print Operator ',
      shift: 1,
      model: 'm-1',
      storeLocation: store,
      kanbanType: 'KD',
      partType: 'Assy',
      process: 'WELD',
      nextProcess: 'PAINT',
      ...overrides,
    }),
  }
}

test('canonical payload uses Master Part and config values', () => {
  const parsed = {
    version: 1 as const,
    kanbanId,
    partNumber: 'p-1',
    line: 'A1',
    qty: 40,
    operator: ' Print Operator ',
    shift: 1 as const,
    model: 'm-1',
    storeLocation: store,
    kanbanType: 'KD' as const,
    partType: 'Assy' as const,
    process: 'WELD',
    nextProcess: 'PAINT',
  }
  assert.equal(canonicalKanbanPayload(parsed, part, config), usedCanonical)
})

test('selection skips a used box and returns the next unused box', () => {
  const first = box()
  const second = box({ operator: 'Other Operator' })
  const result = selectKanbanCode(
    [first, second],
    new Set([usedCanonical]),
    part,
    new Map([['M-1', config]]),
  )
  assert.ok(result)
  assert.notEqual(result, canonical)
  assert.deepEqual(JSON.parse(result!).operator, 'Other Operator')
})

test('selection returns null when every box is used', () => {
  assert.equal(
    selectKanbanCode([box()], new Set([usedCanonical]), part, new Map([['M-1', config]])),
    null,
  )
})

test('selection ignores malformed box payloads and honors model config', () => {
  const bad = { id: 'bad', kanban: '{not-json' }
  const otherConfig = { storeLocation: 'STORE2', kanbanType: 'Reguler', nextProcess: 'QC' }
  const result = selectKanbanCode(
    [bad, box({ model: 'M-2', storeLocation: 'STORE2', kanbanType: 'Reguler', nextProcess: 'QC' })],
    new Set(),
    part,
    new Map([['M-1', config], ['M-2', otherConfig]]),
  )
  assert.ok(result)
  assert.equal(JSON.parse(result!).storeLocation, 'STORE2')
})

test('JSON kanban code is passed through unchanged', async () => {
  const json = box().kanban
  assert.deepEqual(await resolveKanbanScanCode(json), {
    partType: 'Assy',
    code: json,
  })
})

test('plain part number that is not an active production part stays a supplier code', async () => {
  const result = await resolveKanbanScanCode('PART-TIDAK-ADA-123')
  assert.equal(result.partType, null)
  assert.equal(result.code, 'PART-TIDAK-ADA-123')
  assert.equal(result.error, undefined)
})

test('plain part number scan of active production part returns partType for production scan', async () => {
  const original = {
    part: prisma.productionPart.findUnique,
    boxes: prisma.completedBox.findMany,
    configs: prisma.kanbanPartConfig.findMany,
    requests: prisma.productionRequest.findMany,
  }
  prisma.productionPart.findUnique = (async () => ({ ...part, status: 'active', models: ['M-1'] })) as never
  prisma.completedBox.findMany = (async () => [legacyBox()]) as never
  prisma.kanbanPartConfig.findMany = (async () => [{ ...config, partNumber: 'P-1', model: 'M-1', quantity: 40 }]) as never
  prisma.productionRequest.findMany = (async () => []) as never
  try {
    const result = await resolveKanbanScanCode(' p-1 ')
    assert.equal(result.partType, 'Assy')
    assert.equal(result.code, 'P-1')
    assert.equal(result.error, undefined)
    assert.equal(result.status, undefined)
  } finally {
    prisma.productionPart.findUnique = original.part
    prisma.completedBox.findMany = original.boxes
    prisma.kanbanPartConfig.findMany = original.configs
    prisma.productionRequest.findMany = original.requests
  }
})

test('scan processor uses the resolved code and resolves before authorization', () => {
  const process = readFileSync(new URL('../../src/modules/scan/scanProcess.ts', import.meta.url), 'utf8')
  assert.ok(process.includes('deps.createProduction(resolved.code, actor, new Date(input.now))'))
  assert.ok(process.indexOf('deps.resolveCode(') < process.indexOf('deps.authorize('))
})

test('supplier helper marks both existing-row replay paths', () => {
  const lib = readFileSync(new URL('../../src/shared/scan.ts', import.meta.url), 'utf8')
  assert.ok((lib.match(/replayed: true/g) ?? []).length >= 2)
})

test('scan route resolves the code before role authorization', () => {
  const source = readFileSync(new URL('../../src/modules/scan/scan.ts', import.meta.url), 'utf8')
  const lib = readFileSync(new URL('../../src/shared/scan.ts', import.meta.url), 'utf8')
  assert.ok(source.includes('processScanRequest'))
  assert.ok(lib.includes('resolveKanbanScanCode'))
})

test('collect scan mints a server kanbanId and the legacy print handler is retired', () => {
  const scan = readFileSync(new URL('../../src/shared/scan.ts', import.meta.url), 'utf8')
  assert.match(scan, /kanbanId: randomUUID\(\)/)
  const production = readFileSync(new URL('../../src/modules/production/production.ts', import.meta.url), 'utf8')
  assert.ok(!production.includes('randomUUID'))
  assert.ok(!production.includes('completedBox.create'))
})
