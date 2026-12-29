import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { registerHooks } from 'node:module'
import { once } from 'node:events'
import express from 'express'
import jwt from 'jsonwebtoken'

type QueueItem = {
  id: string
  no: number
  partNumber: string
  model: string
  line: string | null
  targetShift: number | null
  productionDate: Date | null
  taken: number
  printedQty: number
  printedKanbans: number
  printStatus: string
  status: string
  archived: boolean
  stock: number
  scanEventId: string | null
  kanban: string
  kanbanId: string | null
  collectPlanId: string | null
  type: string
}

let plan: {
  id: string
  status: string
  revision: number
  lines: Array<{ active: boolean; days: Array<{ active: boolean; releaseKey: string | null; releasedAt: Date | null }> }>
} | null = null
let planItems: QueueItem[] = []
let printJobs: Array<{ queueItemId: string }> = []
let scans: Array<{ queueItemId: string | null; kanbanId: string }> = []
let boxes: Array<{ kanban: string; kanbanId: string | null }> = []
let updateCountOverride: number | null = null
let updateManyCalls = 0
let lastUpdateArgs: unknown = null
let planUpdateCalls = 0
let lastPlanUpdateArgs: unknown = null
let history: Record<string, unknown> | null = null
let historyCalls = 0
let failHistory = false
let transactionCount = 0

function makeItem(overrides: Partial<QueueItem> & { id: string }): QueueItem {
  return {
    no: 1,
    partNumber: 'PN-1',
    model: 'M1',
    line: 'Robot G',
    targetShift: 1,
    productionDate: new Date('2026-12-21T00:00:00.000Z'),
    taken: 10,
    printedQty: 0,
    printedKanbans: 0,
    printStatus: 'pending',
    status: 'waiting',
    archived: false,
    stock: 0,
    scanEventId: null,
    kanban: `K-${overrides.id}`,
    kanbanId: null,
    collectPlanId: null,
    type: 'Assy',
    ...overrides,
  }
}

const tx = {
  $queryRaw: async () => [],
  weeklyProductionPlan: {
    findUnique: async () => plan,
    update: async (args: unknown) => {
      planUpdateCalls++
      lastPlanUpdateArgs = args
      return { revision: (plan?.revision ?? 0) + 1 }
    },
  },
  queueItem: {
    findMany: async () => planItems,
    updateMany: async (args: { where: { id: { in: string[] } }; data: unknown }) => {
      updateManyCalls++
      lastUpdateArgs = args
      return { count: updateCountOverride ?? args.where.id.in.length }
    },
  },
  queuePrintJob: { findMany: async () => printJobs },
  kanbanScanEvent: { findMany: async () => scans },
  completedBox: { findMany: async () => boxes },
  weeklyPlanHistoryEvent: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      historyCalls++
      if (failHistory) throw new Error('history failed')
      history = data
    },
  },
}

const fixture = {
  user: {
    findUnique: async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      role: where.id,
      status: 'active',
      workAreas: [],
      partSkills: [],
      shiftMode: 'non_shift',
    }),
  },
  queueItem: {
    findMany: async () => planItems,
  },
  $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => {
    transactionCount++
    return operation(tx)
  },
}

Object.assign(globalThis, { weeklyPlanCancelItemsFixture: fixture })
const prismaMock = 'data:text/javascript,export const prisma = globalThis.weeklyPlanCancelItemsFixture'
const secret = 'cancel-items-http-unit-test'
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/shared/prisma.js')) {
      return { url: prismaMock, shortCircuit: true }
    }
    if (specifier === '@prisma/client' &&
        context.parentURL?.endsWith('/modules/weekly-plan/productionPlanning.service.ts')) {
      return {
        url: 'data:text/javascript,export const Prisma = { TransactionIsolationLevel: { RepeatableRead: "RepeatableRead", Serializable: "Serializable" } }; export class PrismaClient { constructor() { return globalThis.weeklyPlanCancelItemsFixture } }',
        shortCircuit: true,
      }
    }
    if (specifier === '../config/env.js' && context.parentURL?.endsWith('/middleware/auth.ts')) {
      return {
        url: `data:text/javascript,export const env = { jwtSecret: '${secret}' }`,
        shortCircuit: true,
      }
    }
    return nextResolve(specifier)
  },
})

const module = await import('../../src/modules/weekly-plan/weeklyPlanCancelItems.js')
const { default: router } = await import('../../src/modules/weekly-plan/weeklyPlanRoutes.js')

const app = express()
app.use(express.json())
app.use('/api/weekly-plan', router)
let server: ReturnType<typeof app.listen>
let cancelItemsBaseUrl = ''

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  cancelItemsBaseUrl = `http://127.0.0.1:${address.port}/api/weekly-plan/plan-1/cancel-items`
})

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  hook.deregister()
  Reflect.deleteProperty(globalThis, 'weeklyPlanCancelItemsFixture')
})

type CancelResult = {
  kind: string
  blockers?: Array<{ id: string; reason: string }>
  preserved?: Array<{ id: string; reason: string }>
  response?: {
    planId: string
    targetShift: number
    cancelled: Array<{ id: string; partNumber: string; productionDate: string; pcs: number }>
    preserved: Array<{ id: string; reason: string }>
    progress: {
      totals: {
        plannedUnits: number
        printedUnits: number
        remainingUnits: number
        cancelledUnits: number
        cancelableUnits: number
      }
      rows: Array<{ partNumber: string; queueItems: Array<{ id: string; archived: boolean }> }>
    }
  }
}
const cancelWeeklyPlanItems = Reflect.get(module, 'cancelWeeklyPlanItems') as (
  id: string,
  input: { targetShift: 1 | 2; queueItemIds?: string[]; reason?: string },
  actor: { id: string; name: string },
) => Promise<CancelResult>

function reset(status: string | null = 'approved') {
  plan = status === null ? null : {
    id: 'plan-1',
    status,
    revision: 5,
    lines: [{ active: true, days: [{ active: true, releaseKey: 'rel-1', releasedAt: null }] }],
  }
  planItems = [
    makeItem({ id: 'q1', no: 1 }),
    makeItem({ id: 'q2', no: 2 }),
  ]
  printJobs = []
  scans = []
  boxes = []
  updateCountOverride = null
  updateManyCalls = 0
  lastUpdateArgs = null
  planUpdateCalls = 0
  lastPlanUpdateArgs = null
  history = null
  historyCalls = 0
  failHistory = false
  transactionCount = 0
}

test('selected eligible item is archived, revision increments, and history records ids', async () => {
  reset()
  const result = await cancelWeeklyPlanItems(
    'plan-1',
    { targetShift: 1, queueItemIds: ['q1'], reason: ' Sisa belum dicetak ' },
    { id: 'leader-1', name: 'Leader' },
  )
  assert.equal(result.kind, 'cancelled')
  assert.deepEqual(result.response?.cancelled, [{
    id: 'q1',
    partNumber: 'PN-1',
    productionDate: '2026-12-21',
    pcs: 10,
  }])
  assert.deepEqual(result.response?.preserved, [])
  assert.equal(result.response?.progress.totals.cancelledUnits, 1)
  assert.equal(result.response?.progress.totals.plannedUnits, 1)
  assert.equal(updateManyCalls, 1)
  const updateArgs = lastUpdateArgs as {
    where: { id: { in: string[] } }
    data: { archived: boolean; archivedBy: string; archivedAt: Date }
  }
  assert.deepEqual(updateArgs.where.id.in, ['q1'])
  assert.equal(updateArgs.data.archived, true)
  assert.equal(updateArgs.data.archivedBy, 'Leader')
  assert.ok(updateArgs.data.archivedAt instanceof Date)
  assert.equal(planUpdateCalls, 1)
  assert.deepEqual((lastPlanUpdateArgs as { data: unknown }).data, { revision: { increment: 1 } })
  assert.equal(history?.action, 'cancel-queue-items')
  const summary = (history?.changes as { summary: Record<string, unknown> }).summary
  assert.equal(summary.targetShift, 1)
  assert.equal(summary.mode, 'selected')
  assert.equal(summary.reason, 'Sisa belum dicetak')
  assert.equal(summary.cancelledItemIds, 'q1')
  assert.equal(transactionCount, 1)
  assert.equal(historyCalls, 1)
})

test('selected mode is atomic and rejects blocked items with reasons', async () => {
  const unsafe: Array<Partial<QueueItem>> = [
    { archived: true },
    { status: 'running' },
    { status: 'complete' },
    { printStatus: 'printing' },
    { printStatus: 'unknown' },
    { printStatus: 'printed' },
    { printedQty: 1 },
    { printedKanbans: 1 },
    { stock: 1 },
    { scanEventId: 'scan-1' },
    { kanbanId: 'kanban-1' },
    { collectPlanId: 'collect-1' },
  ]
  for (const overrides of unsafe) {
    reset()
    planItems = [makeItem({ id: 'q1', ...overrides })]
    const result = await cancelWeeklyPlanItems(
      'plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' },
    )
    assert.equal(result.kind, 'blocked', JSON.stringify(overrides))
    assert.equal(result.blockers?.[0].id, 'q1')
    assert.ok(result.blockers?.[0].reason)
    assert.equal(updateManyCalls, 0)
    assert.equal(planUpdateCalls, 0)
    assert.equal(historyCalls, 0)
  }
})

test('selected mode rejects print job, scan, box evidence, wrong shift, and unknown ids', async () => {
  reset()
  printJobs = [{ queueItemId: 'q1' }]
  let result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'blocked')
  assert.match(result.blockers?.[0].reason ?? '', /riwayat cetak|pemindaian/)

  reset()
  scans = [{ queueItemId: null, kanbanId: 'K-q1' }]
  result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'blocked')

  reset()
  boxes = [{ kanban: 'K-q1', kanbanId: null }]
  result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'blocked')
  assert.match(result.blockers?.[0].reason ?? '', /box selesai/)

  reset()
  result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 2, queueItemIds: ['q1'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'blocked')
  assert.match(result.blockers?.[0].reason ?? '', /shift/)

  reset()
  result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, queueItemIds: ['q1', 'missing'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'blocked')
  const blockedIds = result.blockers?.map((blocker) => blocker.id).sort()
  assert.deepEqual(blockedIds, ['missing'])
  assert.equal(updateManyCalls, 0)
})

test('selected mode keeps other eligible item untouched when one item is blocked', async () => {
  reset()
  planItems = [
    makeItem({ id: 'q1', no: 1 }),
    makeItem({ id: 'q2', no: 2, printedKanbans: 1, printStatus: 'printed' }),
  ]
  const result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, queueItemIds: ['q1', 'q2'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'blocked')
  assert.equal(result.blockers?.length, 1)
  assert.equal(result.blockers?.[0].id, 'q2')
  assert.equal(updateManyCalls, 0)
  assert.equal(historyCalls, 0)
})

test('all mode cancels eligible shift items and preserves printed or processing items', async () => {
  reset()
  planItems = [
    makeItem({ id: 'q1', no: 1 }),
    makeItem({ id: 'q2', no: 2, printedKanbans: 1, printedQty: 10, printStatus: 'printed' }),
    makeItem({ id: 'q3', no: 3, printStatus: 'printing' }),
    makeItem({ id: 'q4', no: 4, targetShift: 2 }),
    makeItem({ id: 'q5', no: 5, archived: true }),
  ]
  const result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, reason: 'Bersihkan sisa' }, { id: 'leader-1', name: 'Leader' },
  )
  assert.equal(result.kind, 'cancelled')
  assert.deepEqual(result.response?.cancelled.map((item) => item.id), ['q1'])
  assert.deepEqual(result.response?.preserved.map((item) => item.id).sort(), ['q2', 'q3'])
  const updateArgs = lastUpdateArgs as { where: { id: { in: string[] } } }
  assert.deepEqual(updateArgs.where.id.in, ['q1'])
  assert.equal(result.response?.progress.totals.cancelledUnits, 2)
  const summary = (history?.changes as { summary: Record<string, unknown> }).summary
  assert.equal(summary.mode, 'all')
  assert.equal(summary.preservedCount, 2)
})

test('all mode returns no-candidates when every item on shift is preserved', async () => {
  reset()
  planItems = [
    makeItem({ id: 'q1', printedKanbans: 1, printStatus: 'printed' }),
    makeItem({ id: 'q2', printStatus: 'unknown' }),
  ]
  const result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1 }, { id: 'leader-1', name: 'Leader' },
  )
  assert.equal(result.kind, 'no-candidates')
  assert.deepEqual(result.preserved?.map((item) => item.id).sort(), ['q1', 'q2'])
  assert.equal(updateManyCalls, 0)
  assert.equal(planUpdateCalls, 0)
  assert.equal(historyCalls, 0)
})

test('all mode preserves evidence-backed items', async () => {
  reset()
  planItems = [
    makeItem({ id: 'q1' }),
    makeItem({ id: 'q2', no: 2 }),
  ]
  printJobs = [{ queueItemId: 'q2' }]
  const result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1 }, { id: 'leader-1', name: 'Leader' },
  )
  assert.equal(result.kind, 'cancelled')
  assert.deepEqual(result.response?.cancelled.map((item) => item.id), ['q1'])
  assert.deepEqual(result.response?.preserved.map((item) => item.id), ['q2'])
})

test('progress is marked unreleased when approved plan has no active release', async () => {
  reset()
  plan!.lines = [{ active: true, days: [{ active: true, releaseKey: null, releasedAt: null }] }]
  const result = await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' },
  )
  assert.equal(result.kind, 'cancelled')
  assert.equal(result.response?.progress.released, false)
})

test('missing and cancelled plans return not-found and invalid-status', async () => {
  reset(null)
  assert.equal((await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1 }, { id: 'u', name: 'User' },
  )).kind, 'not-found')
  assert.equal(updateManyCalls, 0)

  reset('cancelled')
  assert.equal((await cancelWeeklyPlanItems(
    'plan-1', { targetShift: 1 }, { id: 'u', name: 'User' },
  )).kind, 'invalid-status')
  assert.equal(updateManyCalls, 0)
})

test('update count mismatch throws rollback error before history and plan revision update', async () => {
  reset()
  updateCountOverride = 0
  await assert.rejects(
    cancelWeeklyPlanItems('plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' }),
    /Antrean berubah/,
  )
  assert.equal(updateManyCalls, 1)
  assert.equal(planUpdateCalls, 0)
  assert.equal(historyCalls, 0)
})

test('history errors propagate so transaction can roll back archive and revision', async () => {
  reset()
  failHistory = true
  await assert.rejects(
    cancelWeeklyPlanItems('plan-1', { targetShift: 1, queueItemIds: ['q1'] }, { id: 'u', name: 'User' }),
    /history failed/,
  )
  assert.equal(historyCalls, 1)
})

async function postCancelItems(role: string, body: unknown) {
  return fetch(cancelItemsBaseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub: role }, secret)}`,
    },
    body: JSON.stringify(body),
  })
}

test('route allows Admin and Leader to cancel items', async () => {
  for (const role of ['admin', 'leader']) {
    reset()
    const response = await postCancelItems(role, {
      targetShift: 1,
      queueItemIds: ['q1'],
    })
    assert.equal(response.status, 200, role)
    const body = await response.json()
    assert.equal(body.targetShift, 1)
    assert.equal(body.cancelled[0].id, 'q1')
  }
})

test('route publishes queue events after a successful partial cancellation', async () => {
  const { queueEventBus } = await import('../../src/shared/scanEvents.js')
  const events: Array<{ kind: string; id: string; queueType: string; partNumber: string; line: string | null; targetShift?: number | null; targetDate?: string | null }> = []
  const unsubscribe = queueEventBus.subscribe((event) => events.push(event))
  try {
    reset()
    const response = await postCancelItems('admin', { targetShift: 1, queueItemIds: ['q1'] })
    assert.equal(response.status, 200)
    assert.equal(events.length, 2)
    for (const event of events) {
      assert.equal(event.kind, 'updated')
      assert.equal(event.queueType, 'Assy')
      assert.equal(event.partNumber, 'PN-1')
      assert.equal(event.line, 'Robot G')
      assert.equal(event.targetShift, 1)
      assert.equal(event.targetDate, '2026-12-21')
    }
    assert.deepEqual(events.map((event) => event.id).sort(), ['q1', 'q2'])

    events.length = 0
    reset()
    const blocked = await postCancelItems('admin', { targetShift: 1, queueItemIds: ['missing'] })
    assert.equal(blocked.status, 409)
    assert.deepEqual(events, [])
  } finally {
    unsubscribe()
  }
})

test('route rejects roles other than Admin and Leader with 403', async () => {
  reset()
  for (const role of ['operator_assy', 'operator_sub_assy', 'management']) {
    const response = await postCancelItems(role, { targetShift: 1, queueItemIds: ['q1'] })
    assert.equal(response.status, 403, role)
  }
  assert.equal(updateManyCalls, 0)
})

test('route rejects targetShift outside 1 or 2 with 400 without touching transactions', async () => {
  reset()
  const beforeTransactions = transactionCount
  for (const targetShift of [0, 3, '1', null, undefined]) {
    const response = await postCancelItems('admin', { targetShift, queueItemIds: ['q1'] })
    assert.equal(response.status, 400, String(targetShift))
  }
  assert.equal(transactionCount, beforeTransactions)
  assert.equal(updateManyCalls, 0)
})
