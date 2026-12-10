import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=public'

import {
  getLatestScanEvent,
  getScanPendingCounts,
  getScanSnapshot,
} from '../src/lib/scanPending.js'

const t1 = '2026-11-27T01:00:00.000Z'
const t2 = '2026-11-27T02:00:00.000Z'
const t3 = '2026-11-27T03:00:00.000Z'
const t4 = '2026-11-27T04:00:00.000Z'

interface LatestRow {
  table: 'productionRequest' | 'materialRequest' | 'queueItem'
  code?: string
  kanban?: string
  partNumber: string
  type?: string
  kanbanId?: string | null
  createdAt: string
}

interface QueueWhere {
  type?: string
  kanban?: { not?: { startsWith?: string } }
  kanbanId?: { not?: null }
}

interface FakeOptions {
  assy?: number
  subAssy?: number
  part?: number
  supplier?: number
  latestRows?: LatestRow[]
}

interface CountArgs {
  where: Record<string, unknown>
}

interface FindManyArgs {
  where?: Record<string, unknown>
  orderBy?: Record<string, unknown>
  take?: number
  select?: Record<string, unknown>
}

function matchesQueueClause(row: LatestRow, clause: QueueWhere): boolean {
  if (clause.type !== undefined) {
    if (typeof clause.type === 'object' && clause.type !== null && 'in' in clause.type) {
      if (!(clause.type.in as string[]).includes(row.type)) return false
    } else if (row.type !== clause.type) return false
  }
  const notStartsWith = clause.kanban?.not?.startsWith
  if (notStartsWith && (row.kanban ?? '').startsWith(notStartsWith)) return false
  if (clause.kanbanId && (row.kanbanId === null || row.kanbanId === undefined)) return false
  return true
}

function rowsFor(rows: LatestRow[], table: LatestRow['table'], args: FindManyArgs): LatestRow[] {
  const where = args.where ?? {}
  const or = where.OR as QueueWhere[] | undefined
  return rows
    .filter((row) => row.table === table)
    .filter((row) => (or ? or.some((clause) => matchesQueueClause(row, clause)) : matchesQueueClause(row, where as QueueWhere)))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, args.take)
}

function createFakeClient(options: FakeOptions = {}) {
  const rows = options.latestRows ?? []
  const client = {
    productionRequest: {
      countArgs: undefined as CountArgs | undefined,
      findManyArgs: undefined as FindManyArgs | undefined,
      count: async (args: CountArgs) => {
        client.productionRequest.countArgs = args
        return options.assy ?? 0
      },
      findMany: async (args: FindManyArgs) => {
        client.productionRequest.findManyArgs = args
        return rowsFor(rows, 'productionRequest', args)
      },
    },
    queueItem: {
      countArgs: [] as CountArgs[],
      findManyArgs: undefined as FindManyArgs | undefined,
      count: async (args: CountArgs) => {
        client.queueItem.countArgs.push(args)
        const type = (args.where as { type?: string }).type
        if (type === 'Assy') return options.assy ?? 0
        if (type === 'Sub_Assy') return options.subAssy ?? 0
        return options.part ?? 0
      },
      findMany: async (args: FindManyArgs) => {
        client.queueItem.findManyArgs = args
        return rowsFor(rows, 'queueItem', args)
      },
    },
    materialRequest: {
      countArgs: undefined as CountArgs | undefined,
      findManyArgs: undefined as FindManyArgs | undefined,
      count: async (args: CountArgs) => {
        client.materialRequest.countArgs = args
        return options.supplier ?? 0
      },
      findMany: async (args: FindManyArgs) => {
        client.materialRequest.findManyArgs = args
        return rowsFor(rows, 'materialRequest', args)
      },
    },
  }
  return client
}

const fakeEmptyClient = createFakeClient()

test('pending counts use authoritative status rules', async () => {
  const calls = createFakeClient({ assy: 2, subAssy: 3, part: 5, supplier: 4 })
  const result = await getScanPendingCounts(calls as never)
  assert.deepEqual(result, { assy: 2, subAssy: 3, part: 5, supplier: 4 })
  assert.equal(calls.productionRequest.countArgs, undefined)
  assert.equal(calls.queueItem.countArgs.length, 3)
  assert.deepEqual(calls.queueItem.countArgs[0].where, {
    type: 'Assy', status: { in: ['waiting', 'running'] }, printStatus: { not: 'printed' },
  })
  assert.deepEqual(calls.queueItem.countArgs[1].where.type, 'Sub_Assy')
  assert.deepEqual(calls.queueItem.countArgs[1].where.status, { in: ['waiting', 'running'] })
  assert.deepEqual(calls.queueItem.countArgs[1].where.printStatus, { not: 'printed' })
  assert.equal((calls.queueItem.countArgs[1].where.kanban as { not: { startsWith: string } }).not.startsWith, 'AUTO-')
  assert.deepEqual(calls.queueItem.countArgs[2].where.type, {
    in: ['Press_Part', 'Child_Part', 'Bolt', 'Nut'],
  })
  assert.deepEqual(calls.queueItem.countArgs[2].where.printStatus, { not: 'printed' })
  assert.deepEqual(calls.materialRequest.countArgs.where, {
    kind: 'receiving', destination: 'Supplier', status: 'waiting',
  })
})

test('snapshot returns null latest when no request rows exist', async () => {
  const snapshot = await getScanSnapshot(fakeEmptyClient as never)
  assert.deepEqual(snapshot.pending, { assy: 0, subAssy: 0, part: 0, supplier: 0 })
  assert.equal(snapshot.latest, null)
})

test('latest snapshot reads all three queue sources including queueItem', async () => {
  const client = createFakeClient({
    latestRows: [
      { table: 'productionRequest', code: 'SCAN-ASSY-1', partNumber: 'ASSY-1', type: 'Assy', createdAt: t1 },
      { table: 'materialRequest', code: 'SQ-SUP-1', partNumber: '5220BA42', createdAt: t2 },
      { table: 'queueItem', kanban: 'SCAN-SUB-1', partNumber: 'SUB-1', type: 'Sub_Assy', createdAt: t3 },
    ],
  })
  const latest = await getLatestScanEvent(client as never)
  assert.equal(latest?.requestCode, 'SCAN-SUB-1')
  assert.equal(latest?.destination, 'sub-assy')
  assert.equal(latest?.partNumber, 'SUB-1')
  assert.equal(latest?.source, 'snapshot')
  assert.equal(latest?.at, t3)
  assert.ok(client.productionRequest.findManyArgs)
  assert.ok(client.materialRequest.findManyArgs)
  assert.ok(client.queueItem.findManyArgs)
})

test('latest snapshot chooses newest row across all three sources', async () => {
  const client = createFakeClient({
    latestRows: [
      { table: 'queueItem', kanban: 'SCAN-SUB-OLD', partNumber: 'SUB-1', type: 'Sub_Assy', createdAt: t1 },
      { table: 'materialRequest', code: 'SQ-SUP-OLD', partNumber: '5220BA42', createdAt: t2 },
      { table: 'productionRequest', code: 'SCAN-ASSY-NEW', partNumber: 'ASSY-1', type: 'Assy', createdAt: t4 },
    ],
  })
  const latest = await getLatestScanEvent(client as never)
  assert.equal(latest?.requestCode, 'SCAN-ASSY-NEW')
  assert.equal(latest?.destination, 'assy')
  assert.equal(latest?.source, 'snapshot')
})

test('latest snapshot ignores AUTO- sub assy kanban rows', async () => {
  const client = createFakeClient({
    latestRows: [
      { table: 'queueItem', kanban: 'SCAN-SUB-MANUAL', partNumber: 'SUB-1', type: 'Sub_Assy', createdAt: t1 },
      { table: 'queueItem', kanban: 'AUTO-SUB-1', partNumber: 'SUB-2', type: 'Sub_Assy', createdAt: t4 },
    ],
  })
  const latest = await getLatestScanEvent(client as never)
  assert.equal(latest?.requestCode, 'SCAN-SUB-MANUAL')
  const where = client.queueItem.findManyArgs?.where as { OR?: QueueWhere[] } | undefined
  assert.equal(where?.OR?.find((clause) => clause.type === 'Sub_Assy')?.kanban?.not?.startsWith, 'AUTO-')
  assert.ok(where?.OR?.some((clause) => clause.type === 'Assy' && clause.kanbanId?.not === null))
})

test('latest snapshot includes collect-flow assy queue items', async () => {
  const client = createFakeClient({
    latestRows: [
      { table: 'queueItem', kanban: 'SCAN-ASSY-LEGACY', partNumber: 'ASSY-OLD', type: 'Assy', kanbanId: null, createdAt: t1 },
      { table: 'queueItem', kanban: 'SCAN-ASSY-COLLECT', partNumber: 'ASSY-NEW', type: 'Assy', kanbanId: 'K-COLLECT-1', createdAt: t2 },
    ],
  })
  const latest = await getLatestScanEvent(client as never)
  assert.equal(latest?.requestCode, 'SCAN-ASSY-COLLECT')
  assert.equal(latest?.destination, 'assy')
  assert.equal(latest?.partNumber, 'ASSY-NEW')
  assert.equal(latest?.source, 'snapshot')
  assert.equal(latest?.at, t2)
})

test('latest snapshot includes collect-flow part queue items', async () => {
  const client = createFakeClient({
    latestRows: [
      { table: 'queueItem', kanban: 'SCAN-PRESS-OLD', partNumber: 'PRESS-OLD', type: 'Press_Part', kanbanId: null, createdAt: t1 },
      { table: 'queueItem', kanban: 'SCAN-PRESS-NEW', partNumber: 'PRESS-NEW', type: 'Press_Part', kanbanId: 'K-PRESS-1', createdAt: t3 },
    ],
  })
  const latest = await getLatestScanEvent(client as never)
  assert.equal(latest?.requestCode, 'SCAN-PRESS-NEW')
  assert.equal(latest?.destination, 'part')
  assert.ok(client.queueItem.findManyArgs?.where)
})

test('snapshot combines pending counts with latest event', async () => {
  const client = createFakeClient({
    assy: 5,
    subAssy: 6,
    part: 0,
    supplier: 7,
    latestRows: [
      { table: 'materialRequest', code: 'SQ-SUP-2', partNumber: '5220BA42', createdAt: t2 },
    ],
  })
  const snapshot = await getScanSnapshot(client as never)
  assert.deepEqual(snapshot.pending, { assy: 5, subAssy: 6, part: 0, supplier: 7 })
  assert.equal(snapshot.latest?.requestCode, 'SQ-SUP-2')
  assert.equal(snapshot.latest?.destination, 'supplier')
  assert.equal(snapshot.latest?.source, 'snapshot')
})

test('a scoped snapshot filters queue counts and hides supplier material', async () => {
  const scope = { AND: [{ line: 'Robot G' }, { type: { in: ['Assy'] } }] }
  const client = createFakeClient({ assy: 2, subAssy: 1, part: 3, supplier: 9 })
  await getScanSnapshot(client as never, scope)

  for (const args of client.queueItem.countArgs) {
    assert.ok(Array.isArray((args.where as { AND?: unknown[] }).AND), 'queue count must carry the area scope')
    const and = (args.where as { AND: unknown[] }).AND
    assert.ok(and.includes(scope), 'area scope must be ANDed into the pending filter')
  }
  assert.deepEqual(client.materialRequest.countArgs?.where, { id: { in: [] } })
})

test('a scoped snapshot drops material requests and scopes the latest queue read', async () => {
  const scope = { AND: [{ line: 'Robot G' }] }
  const client = createFakeClient({
    latestRows: [
      { table: 'materialRequest', code: 'SQ-SUP-3', partNumber: '5220BA42', createdAt: t3 },
      { table: 'queueItem', kanban: 'SCAN-ASSY-3', partNumber: 'ASSY-3', type: 'Assy', createdAt: t4 },
    ],
  })
  const latest = await getLatestScanEvent(client as never, scope)
  assert.equal(latest?.requestCode, 'SCAN-ASSY-3')
  assert.deepEqual(client.materialRequest.findManyArgs?.where, { id: { in: [] } })
  assert.ok(Array.isArray((client.queueItem.findManyArgs?.where as { AND?: unknown[] }).AND))
})
