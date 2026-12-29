import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { registerHooks } from 'node:module'

type Queue = {
  id: string
  archived: boolean
  status: string
  printStatus: string
  printedQty: number
  printedKanbans: number
  scanEventId: string | null
  kanbanId: string | null
  collectPlanId: string | null
  stock: number
  partNumber: string
  line: string | null
  type: string
  targetShift: number | null
  productionDate: Date | null
  collectDate: Date | null
}

let plan: { status: string; revision: number } | null = null
let queues: Queue[] = []
let printJobs = 0
let scans = 0
let deletedQueueCount = 0
let deletedSlots = 0
let history: Record<string, unknown> | null = null
let failHistory = false
let transactionCount = 0

const tx = {
  $queryRaw: async () => [],
  weeklyProductionPlan: {
    findUnique: async () => plan,
    update: async ({ data }: { data: { status: string } }) => ({ ...plan, status: data.status, revision: (plan?.revision ?? 0) + 1 }),
  },
  queueItem: {
    findMany: async () => queues,
    deleteMany: async () => {
      deletedQueueCount = queues.length
      return { count: deletedQueueCount }
    },
  },
  weeklyPlanReleaseSlot: { deleteMany: async () => { deletedSlots++; return { count: 1 } } },
  completedBox: { count: async () => 0 },
  queuePrintJob: { count: async () => printJobs },
  kanbanScanEvent: { count: async () => scans },
  weeklyPlanHistoryEvent: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (failHistory) throw new Error('history failed')
      history = data
    },
  },
}
const fixture = {
  $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => {
    transactionCount++
    return operation(tx)
  },
}
Object.assign(globalThis, { weeklyPlanCancelFixture: fixture })
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '../../shared/prisma.js' && context.parentURL?.endsWith('/modules/weekly-plan/weeklyPlanCancel.ts')) {
      return { url: 'data:text/javascript,export const prisma = globalThis.weeklyPlanCancelFixture', shortCircuit: true }
    }
    return nextResolve(specifier)
  },
})

const module = await import('../../src/modules/weekly-plan/weeklyPlanCancel.js')
const cancelWeeklyPlanWithQueue = Reflect.get(module, 'cancelWeeklyPlanWithQueue') as (
  id: string, actor: { id: string; name: string }, reason?: string
) => Promise<{ kind: string; plan?: { status: string; revision: number } }>

after(() => {
  hook.deregister()
  Reflect.deleteProperty(globalThis, 'weeklyPlanCancelFixture')
})

function reset(status = 'approved') {
  plan = { status, revision: 4 }
  queues = [{
    id: 'item-1', archived: false, status: 'waiting', printStatus: 'pending',
    printedQty: 0, printedKanbans: 0, scanEventId: null, kanbanId: null,
    collectPlanId: null, stock: 0,
    partNumber: 'PN-1', line: 'Robot G', type: 'Assy', targetShift: 1,
    productionDate: new Date('2026-12-21T00:00:00.000Z'), collectDate: null,
  }]
  printJobs = 0
  scans = 0
  deletedQueueCount = 0
  deletedSlots = 0
  history = null
  failHistory = false
  transactionCount = 0
}

test('approved schedule cancellation removes unused ASSY queue and frees slots while keeping History', async () => {
  reset()
  queues.push({ ...queues[0], id: 'old-item', archived: true })
  const result = await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' }, 'Coba-coba')
  assert.equal(result.kind, 'cancelled')
  assert.equal(result.plan?.status, 'cancelled')
  assert.equal(result.plan?.revision, 5)
  assert.equal(deletedQueueCount, 2)
  assert.equal(deletedSlots, 1)
  assert.equal((history?.changes as { summary: { removedQueueItems: number } }).summary.removedQueueItems, 2)
  assert.equal(transactionCount, 1)
})

test('draft cancellation preserves existing behavior without queue archival', async () => {
  reset('draft')
  queues = []
  const result = await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })
  assert.equal(result.kind, 'cancelled')
  assert.equal(deletedQueueCount, 0)
  assert.equal(history?.action, 'cancel')
})

test('unsafe active queue or print and scan records block cancellation', async () => {
  for (const unsafe of [
    { status: 'running' }, { status: 'complete' }, { printStatus: 'printing' },
    { printStatus: 'printed' }, { printedQty: 1 }, { printedKanbans: 1 },
    { scanEventId: 'scan-1' }, { kanbanId: 'kanban-1' }, { stock: 1 },
  ]) {
    reset()
    queues = [{ ...queues[0], ...unsafe }]
    assert.equal((await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })).kind, 'blocked')
    assert.equal(deletedQueueCount, 0)
    assert.equal(history, null)
  }
  reset()
  printJobs = 1
  assert.equal((await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })).kind, 'blocked')
  reset()
  scans = 1
  assert.equal((await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })).kind, 'blocked')
  reset()
  queues = [{ ...queues[0], archived: true, printStatus: 'printed' }]
  assert.equal((await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })).kind, 'blocked')
})

test('missing and cancelled plans cannot be cancelled again', async () => {
  reset()
  plan = null
  assert.equal((await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })).kind, 'not-found')
  reset('cancelled')
  assert.equal((await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })).kind, 'invalid-status')
})

test('history errors propagate so transaction can roll back queue and status changes', async () => {
  reset()
  failHistory = true
  await assert.rejects(cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' }), /history failed/)
})

test('cancellation publishes deleted queue events only after commit', async () => {
  const { queueEventBus } = await import('../../src/shared/scanEvents.js')
  const events: Array<{ kind: string; id: string; queueType: string; partNumber: string; line: string | null; targetShift?: number | null; targetDate?: string | null }> = []
  const unsubscribe = queueEventBus.subscribe((event) => events.push(event))
  try {
    reset()
    await cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' })
    assert.equal(events.length, 1)
    assert.equal(events[0].kind, 'deleted')
    assert.equal(events[0].id, 'item-1')
    assert.equal(events[0].queueType, 'Assy')
    assert.equal(events[0].partNumber, 'PN-1')
    assert.equal(events[0].line, 'Robot G')
    assert.equal(events[0].targetShift, 1)
    assert.equal(events[0].targetDate, '2026-12-21')

    events.length = 0
    reset()
    failHistory = true
    await assert.rejects(cancelWeeklyPlanWithQueue('plan-1', { id: 'admin-1', name: 'Admin' }), /history failed/)
    assert.deepEqual(events, [])
  } finally {
    unsubscribe()
  }
})
