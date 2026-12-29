import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { after, test } from 'node:test'
import { registerHooks } from 'node:module'

const servicePath = new URL('../../src/modules/weekly-plan/weeklyPlanDelete.ts', import.meta.url)
const serviceExists = existsSync(servicePath)
const routeSource = readFileSync(new URL('../../src/modules/weekly-plan/weeklyPlanRoutes.ts', import.meta.url), 'utf8')

test('weekly plan delete service exists', () => {
  assert.ok(serviceExists, 'weeklyPlanDelete.ts is missing')
})

test('permanent delete route requires Admin', () => {
  assert.match(routeSource, /router\.delete\(['"]\/:id['"],\s*requireRole\('admin'\)/)
})

if (serviceExists) {
  let currentPlan: { status: string; previousRevisionId: string | null } | null = null
  let nextRevisionExists = false
  let linkedItems: Array<{
    id: string; kanban: string; archived: boolean; status: string; printStatus: string
    printedQty: number; printedKanbans: number; stock: number
    scanEventId: string | null; kanbanId: string | null; collectPlanId: string | null
    partNumber: string; line: string | null; type: string; targetShift: number | null
    productionDate: Date | null; collectDate: Date | null
  }> = []
  let printJobs = 0
  let scans = 0
  let completedBoxes = 0
  let failAt: string | null = null
  let transactionCalls = 0
  const deleteCalls: string[] = []

  const recordDelete = async (name: string) => {
    deleteCalls.push(name)
    if (failAt === name) throw new Error(`simulated ${name} delete failure`)
    return { count: 1 }
  }

  const tx = {
    $queryRaw: async () => [],
    weeklyProductionPlan: {
      findUnique: async () => currentPlan,
      findFirst: async () => nextRevisionExists ? { id: 'next-plan' } : null,
      delete: async () => recordDelete('plan'),
    },
    weeklyProductionPlanDay: { deleteMany: async () => recordDelete('days') },
    weeklyProductionPlanLine: { deleteMany: async () => recordDelete('lines') },
    weeklyPlanReleaseSlot: {
      deleteMany: async () => recordDelete('slots'),
    },
    queueItem: {
      findMany: async () => linkedItems,
      deleteMany: async () => recordDelete('queue'),
    },
    queuePrintJob: { count: async () => printJobs },
    kanbanScanEvent: { count: async () => scans },
    completedBox: { count: async () => completedBoxes },
  }
  const fixture = {
    $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => {
      transactionCalls++
      return operation(tx)
    },
  }

  Object.assign(globalThis, { weeklyPlanDeleteFixture: fixture })
  const prismaMock = 'data:text/javascript,export const prisma = globalThis.weeklyPlanDeleteFixture'
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '../../shared/prisma.js' &&
        context.parentURL?.endsWith('/modules/weekly-plan/weeklyPlanDelete.ts')
      ) {
        return { url: prismaMock, shortCircuit: true }
      }
      return nextResolve(specifier)
    },
  })

  const { deleteWeeklyPlanWithQueue } = await import('../../src/modules/weekly-plan/weeklyPlanDelete.js')

  after(() => {
    hook.deregister()
    Reflect.deleteProperty(globalThis, 'weeklyPlanDeleteFixture')
  })

  function reset(plan: typeof currentPlan = { status: 'draft', previousRevisionId: null }) {
    currentPlan = plan
    nextRevisionExists = false
    linkedItems = []
    printJobs = 0
    scans = 0
    completedBoxes = 0
    failAt = null
    transactionCalls = 0
    deleteCalls.length = 0
  }

  test('deletes draft slots, days, lines, and plan in order inside a transaction', async () => {
    reset()

    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'deleted')
    assert.deepEqual(deleteCalls, ['slots', 'days', 'lines', 'plan'])
    assert.equal(transactionCalls, 1)
  })

  test('rejects missing plans without deleting records', async () => {
    reset(null)
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'not-found')
    assert.deepEqual(deleteCalls, [])
  })

  test('rejects plans linked to either side of a revision chain', async () => {
    reset({ status: 'draft', previousRevisionId: 'previous-plan' })
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'has-dependencies')
    assert.deepEqual(deleteCalls, [])

    reset()
    nextRevisionExists = true
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'has-dependencies')
    assert.deepEqual(deleteCalls, [])
  })

  test('propagates child deletion failures without deleting the plan', async () => {
    reset()
    failAt = 'lines'

    await assert.rejects(deleteWeeklyPlanWithQueue('plan-1'), /simulated lines delete failure/)
    assert.deepEqual(deleteCalls, ['slots', 'days', 'lines'])
  })

  const untouched = {
    id: 'queue-1', kanban: 'queue-kanban-1', archived: false, status: 'waiting', printStatus: 'pending',
    printedQty: 0, printedKanbans: 0, stock: 0, scanEventId: null,
    kanbanId: null, collectPlanId: null,
    partNumber: 'PN-1', line: 'Robot G', type: 'Assy', targetShift: 1,
    productionDate: new Date('2026-12-21T00:00:00.000Z'), collectDate: null,
  }

  test('removes approved trial schedule, its archived queue, and release slots before plan', async () => {
    reset({ status: 'approved', previousRevisionId: null })
    linkedItems = [untouched, { ...untouched, id: 'archived-queue', archived: true }]
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'deleted')
    assert.deepEqual(deleteCalls, ['queue', 'slots', 'days', 'lines', 'plan'])
    assert.equal(transactionCalls, 1)
  })

  test('rejects printed, started, scanned, stocked, and previously processed queue items', async () => {
    for (const unsafe of [
      { status: 'running' }, { status: 'complete' }, { printStatus: 'printing' },
      { printStatus: 'printed' }, { printStatus: 'unknown' }, { printedQty: 1 },
      { printedKanbans: 1 }, { stock: 1 }, { scanEventId: 'scan-1' },
      { kanbanId: 'kanban-1' }, { collectPlanId: 'collect-1' },
    ]) {
      reset({ status: 'approved', previousRevisionId: null })
      linkedItems = [{ ...untouched, archived: true, ...unsafe }]
      assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'has-production-evidence')
      assert.deepEqual(deleteCalls, [])
    }
    for (const evidence of ['print', 'scan', 'box'] as const) {
      reset({ status: 'approved', previousRevisionId: null })
      linkedItems = [untouched]
      if (evidence === 'print') printJobs = 1
      if (evidence === 'scan') scans = 1
      if (evidence === 'box') completedBoxes = 1
      assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'has-production-evidence')
      assert.deepEqual(deleteCalls, [])
    }
  })

  test('rejects revision chains and unexpected statuses', async () => {
    reset({ status: 'approved', previousRevisionId: 'older-plan' })
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'has-dependencies')
    reset({ status: 'approved', previousRevisionId: null })
    nextRevisionExists = true
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'has-dependencies')
    reset({ status: 'invalid', previousRevisionId: null })
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'not-eligible')
    reset({ status: 'cancelled', previousRevisionId: null })
    assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'deleted')
  })

  test('failure deleting release slots prevents deletion of the parent plan', async () => {
    reset({ status: 'approved', previousRevisionId: null })
    linkedItems = [untouched]
    failAt = 'slots'
    await assert.rejects(deleteWeeklyPlanWithQueue('plan-1'), /simulated slots delete failure/)
    assert.deepEqual(deleteCalls, ['queue', 'slots'])
  })

  test('deletion publishes deleted queue events only after commit', async () => {
    const { queueEventBus } = await import('../../src/shared/scanEvents.js')
    const events: Array<{ kind: string; id: string; queueType: string; partNumber: string; line: string | null; targetShift?: number | null; targetDate?: string | null }> = []
    const unsubscribe = queueEventBus.subscribe((event) => events.push(event))
    try {
      reset({ status: 'approved', previousRevisionId: null })
      linkedItems = [untouched, { ...untouched, id: 'archived-queue', archived: true }]
      assert.equal(await deleteWeeklyPlanWithQueue('plan-1'), 'deleted')
      assert.equal(events.length, 2)
      for (const [index, event] of events.entries()) {
        assert.equal(event.kind, 'deleted')
        assert.equal(event.id, index === 0 ? 'queue-1' : 'archived-queue')
        assert.equal(event.queueType, 'Assy')
        assert.equal(event.partNumber, 'PN-1')
        assert.equal(event.line, 'Robot G')
        assert.equal(event.targetShift, 1)
        assert.equal(event.targetDate, '2026-12-21')
      }

      events.length = 0
      reset({ status: 'approved', previousRevisionId: null })
      linkedItems = [untouched]
      failAt = 'slots'
      await assert.rejects(deleteWeeklyPlanWithQueue('plan-1'), /simulated slots delete failure/)
      assert.deepEqual(events, [])
    } finally {
      unsubscribe()
    }
  })
}
