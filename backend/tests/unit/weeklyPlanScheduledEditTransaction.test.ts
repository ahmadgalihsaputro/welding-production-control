import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { registerHooks } from 'node:module'

const futureDate = new Date('2099-01-05T00:00:00.000Z')
let writes = 0
let replacementCycleTime = 60
let workAreaAvailable = true
let foreignReleaseSlot = false
let queueStartsWhenLocked = false
let createdQueueData: Record<string, unknown> | null = null
let deactivatedDays = 0
const queueItem = {
  id: 'queue-running',
  no: 1,
  partNumber: 'PN-1',
  line: 'Robot G',
  type: 'Assy',
  planStatus: 'planned',
  productionDate: futureDate,
  targetShift: 1,
  taken: 10,
  status: 'running',
  printStatus: 'pending',
  printedQty: 0,
  printedKanbans: 0,
  archived: false,
}
const plan = {
  id: 'plan-1',
  planNumber: 'WPP-1',
  revision: 2,
  status: 'approved',
  approvedAt: new Date('2026-12-21T00:00:00.000Z'),
  approvedOverload: false,
  periodStart: futureDate,
  periodEnd: new Date('2099-01-08T00:00:00.000Z'),
  lines: [{
    id: 'line-1',
    planId: 'plan-1',
    partNumber: 'PN-1',
    model: 'MODEL-1',
    line: 'Robot G',
    customerCollectQty: 10,
    qtyPerKanban: 10,
    qtyPerKanbanSource: 'packaging',
    active: true,
    createdAt: futureDate,
    part: {
      partNumber: 'PN-1',
      line: 'Robot G',
      type: 'Assy',
      process: 'Welding',
      models: ['MODEL-1'],
      packaging: 10,
      cycleTime: 60,
      updatedAt: futureDate,
      status: 'active',
    },
    days: [{
      id: 'day-1',
      lineId: 'line-1',
      collectDate: futureDate,
      customerCollectQty: 10,
      active: true,
      productionDate: futureDate,
      plannedQtyPcs: 10,
      backlogPcs: 0,
      allocationStatus: 'OK',
      targetShift: 1,
      plannedKanban: 1,
      partialPcs: 0,
      allocationSnapshot: {
        version: 2,
        planId: 'plan-1',
        dayId: 'day-1',
        lineId: 'line-1',
        partNumber: 'PN-1',
        line: 'Robot G',
        model: 'MODEL-1',
        process: 'Welding',
        type: 'Assy',
        collectDate: '2099-01-05',
        productionDate: '2099-01-05',
        allocationStatus: 'OK',
        qtyPerKanban: 10,
        allowPartialBoxes: false,
        roundedTargetPcs: 10,
        roundingPcs: 0,
        s1Pcs: 10,
        s2Pcs: 0,
        backlogPcs: 0,
        units: [{ shift: 1, sequence: 0, pcs: 10, isPartial: false, durationSeconds: 600 }],
      },
      releaseKey: 'release-1',
      releasedAt: futureDate,
      releaseSlots: [{
        id: 'slot-1',
        partNumber: 'PN-1',
        productionDate: futureDate,
        targetShift: 1,
        queueItems: [queueItem],
      }],
    }],
  }],
}
const client = {
  $transaction: async (operation: (tx: typeof client) => Promise<unknown>) => operation(client),
  $queryRaw: async (query: TemplateStringsArray) => {
    if (queueStartsWhenLocked && query.join('').includes('"QueueItem"')) queueItem.status = 'running'
    return [{ nextval: 2n }]
  },
  shiftConfig: {
    findMany: async () => [
      { name: 'Shift 1', workHours: 8, maxOvertimeMinutes: 200, operatorCount: 1 },
      { name: 'Shift 2', workHours: 7, maxOvertimeMinutes: 150, operatorCount: 1 },
    ],
  },
  appSetting: {
    findUnique: async () => ({ value: { workdays: [1, 2, 3, 4, 5], holidays: [] } }),
  },
  weeklyProductionPlan: {
    findUniqueOrThrow: async () => plan,
    update: async () => {
      writes++
      return { revision: 3 }
    },
  },
  productionPart: {
    findMany: async () => [plan.lines[0].part, {
      partNumber: 'PN-2',
      models: ['MODEL-2'],
      line: 'Robot G',
      type: 'Assy',
      process: 'Welding',
      status: 'active',
      placeholder: false,
      packaging: 10,
      cycleTime: replacementCycleTime,
      updatedAt: futureDate,
    }],
  },
  workArea: {
    findMany: async () => workAreaAvailable ? [{ line: 'Robot G', type: 'Assy', process: 'Welding' }] : [],
  },
  weeklyProductionPlanLine: {
    update: async ({ data }: { data: Record<string, unknown> }) => {
      writes++
      return { id: 'line-1', createdAt: futureDate, ...data }
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      writes++
      return { id: 'line-2', createdAt: futureDate, ...data }
    },
  },
  weeklyProductionPlanDay: {
    updateMany: async () => {
      writes++
      deactivatedDays++
      return { count: 1 }
    },
    update: async ({ data }: { data: Record<string, unknown> }) => {
      writes++
      return { ...plan.lines[0].days[0], ...data }
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      writes++
      return { id: `day-new-${writes}`, ...data }
    },
  },
  weeklyPlanReleaseSlot: {
    create: async () => {
      writes++
      return { id: 'slot-new' }
    },
  },
  queueItem: {
    findFirst: async ({ where }: { where: { weeklyPlanReleaseSlotId?: string | null } }) =>
      foreignReleaseSlot && where.weeklyPlanReleaseSlotId !== null ? { id: 'foreign-kanban' } : null,
    findMany: async () => foreignReleaseSlot ? [{
      productionDate: futureDate, targetShift: 1, archived: false, taken: 10, printedQty: 0,
      part: { cycleTime: 60 },
      weeklyPlanReleaseSlot: { planDay: {
        allocationSnapshot: { version: 2, units: [{ pcs: 10, durationSeconds: 1200 }] },
        line: { cycleTimeSeconds: 60 },
      } },
    }] : [],
    updateMany: async () => {
      writes++
      return { count: 1 }
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      writes++
      createdQueueData = data
      return {}
    },
    aggregate: async () => ({ _max: { no: 1 } }),
  },
  weeklyPlanHistoryEvent: { create: async () => { writes++; return {} } },
  auditLog: { create: async () => { writes++; return {} } },
}
Object.assign(globalThis, { weeklyPlanScheduledEditFixture: client })

const prismaMock = 'data:text/javascript,export const Prisma = { JsonNull: null, join: (values) => values, TransactionIsolationLevel: { Serializable: "Serializable", RepeatableRead: "RepeatableRead" } }; export class PrismaClient { constructor() { return globalThis.weeklyPlanScheduledEditFixture } }'
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@prisma/client' && context.parentURL?.endsWith('/modules/weekly-plan/productionPlanning.service.ts')) {
      return { url: prismaMock, shortCircuit: true }
    }
    return nextResolve(specifier)
  },
})
const {
  calculateScheduledWeeklyPlanEditPreview,
  editScheduledWeeklyPlanToQueue,
  WeeklyPlanQueueEditConflictError,
  WeeklyPlanPreviewStaleError,
  WeeklyPlanScheduleReconciliationError,
} = await import('../../src/modules/weekly-plan/productionPlanning.service.js')

after(() => {
  hook.deregister()
  Reflect.deleteProperty(globalThis, 'weeklyPlanScheduledEditFixture')
})

test('started queue work blocks scheduled edits before any plan or queue write', async () => {
  queueItem.status = 'running'
  writes = 0
  replacementCycleTime = 60
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview(
    'plan-1',
    input,
    undefined,
    client as never,
  )
  await assert.rejects(
    editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
      ...input,
      previewFingerprint: preview.previewFingerprint,
    }),
    (error: unknown) => {
      assert.ok(error instanceof WeeklyPlanQueueEditConflictError)
      assert.equal(error.blockers[0].queueItemId, 'queue-running')
      assert.equal(error.blockers[0].code, 'QUEUE_ITEM_LOCKED')
      return true
    },
  )
  assert.equal(writes, 0)
})

test('Master Data changes after preview reject the edit before any write', async () => {
  queueItem.status = 'running'
  writes = 0
  replacementCycleTime = 60
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview(
    'plan-1',
    input,
    undefined,
    client as never,
  )
  replacementCycleTime = 120

  await assert.rejects(
    editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
      ...input,
      previewFingerprint: preview.previewFingerprint,
    }),
    WeeklyPlanPreviewStaleError,
  )
  assert.equal(writes, 0)
})

test('WorkArea removal after preview rejects the edit before any write', async () => {
  queueItem.status = 'waiting'
  writes = 0
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview(
    'plan-1',
    input,
    undefined,
    client as never,
  )
  workAreaAvailable = false

  try {
    await assert.rejects(
      editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
        ...input,
        previewFingerprint: preview.previewFingerprint,
      }),
      (error: unknown) => error instanceof Error && /WorkArea/i.test(error.message),
    )
    assert.equal(writes, 0)
  } finally {
    workAreaAvailable = true
  }
})

test('scheduled edits reject a changed plan number before any write', async () => {
  queueItem.status = 'waiting'
  writes = 0
  const input = {
    planNumber: 'WPP-CHANGED',
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview(
    'plan-1',
    input,
    undefined,
    client as never,
  )

  await assert.rejects(
    editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
      ...input,
      previewFingerprint: preview.previewFingerprint,
    }),
    (error: unknown) => error instanceof Error && /plan number/i.test(error.message),
  )
  assert.equal(writes, 0)
})

test('a queue state change after row locking rejects the edit before writes', async () => {
  queueItem.status = 'waiting'
  queueStartsWhenLocked = true
  writes = 0
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview('plan-1', input, undefined, client as never)

  try {
    await assert.rejects(
      editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
        ...input,
        previewFingerprint: preview.previewFingerprint,
      }),
      WeeklyPlanQueueEditConflictError,
    )
    assert.equal(writes, 0)
  } finally {
    queueStartsWhenLocked = false
    queueItem.status = 'waiting'
  }
})

test('another plan can own a release slot in the same shift without blocking an edit', async () => {
  queueItem.status = 'waiting'
  replacementCycleTime = 60
  foreignReleaseSlot = true
  writes = 0
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview('plan-1', input, undefined, client as never)

  try {
    assert.equal(preview.dailyAllocations[0].s1Allocation?.normalSpareMinutes, 450)
    const result = await editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
      ...input,
      previewFingerprint: preview.previewFingerprint,
    })
    assert.equal(result.createdQueueItems, 1)
    assert.equal(createdQueueData?.weeklyPlanReleaseSlotId, 'slot-new')
  } finally {
    foreignReleaseSlot = false
  }
})

test('editing a plan can requeue cancelled demand without restoring the archived Kanban', async () => {
  queueItem.status = 'waiting'
  queueItem.archived = true
  writes = 0
  createdQueueData = null
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-05',
    lines: [{ partNumber: 'PN-1', customerCollectQty: 10 }],
  }

  try {
    const preview = await calculateScheduledWeeklyPlanEditPreview('plan-1', input, undefined, client as never)
    const result = await editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
      ...input,
      previewFingerprint: preview.previewFingerprint,
    })
    assert.equal(result.createdQueueItems, 1)
    assert.equal(result.archivedQueueItems, 0)
    assert.equal(createdQueueData?.weeklyPlanReleaseSlotId, 'slot-1')
    assert.equal(queueItem.archived, true)
  } finally {
    queueItem.archived = false
  }
})

test('waiting queue differences are archived and new kanbans are added atomically', async () => {
  queueItem.status = 'waiting'
  replacementCycleTime = 60
  writes = 0
  createdQueueData = null
  deactivatedDays = 0
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview(
    'plan-1',
    input,
    undefined,
    client as never,
  )

  const result = await editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
    ...input,
    previewFingerprint: preview.previewFingerprint,
  })

  assert.equal(result.createdQueueItems, 1)
  assert.equal(result.archivedQueueItems, 1)
  assert.equal(createdQueueData?.partNumber, 'PN-2')
  assert.equal(createdQueueData?.weeklyPlanReleaseSlotId, 'slot-new')
  assert.equal(deactivatedDays, 1)
  assert.ok(writes > 0)
})

test('legacy scheduled rows without linked queue evidence cannot create replacement kanbans', async () => {
  const day = plan.lines[0].days[0]
  const releaseSlots = day.releaseSlots
  day.releaseSlots = []
  writes = 0
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview(
    'plan-1',
    input,
    undefined,
    client as never,
  )

  try {
    await assert.rejects(
      editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
        ...input,
        previewFingerprint: preview.previewFingerprint,
      }),
      WeeklyPlanScheduleReconciliationError,
    )
    assert.equal(writes, 0)
  } finally {
    day.releaseSlots = releaseSlots
  }
})

test('approved but unreleased schedules cannot be edited as queue-owned work', async () => {
  const day = plan.lines[0].days[0]
  const saved = { releaseKey: day.releaseKey, releasedAt: day.releasedAt, releaseSlots: day.releaseSlots }
  day.releaseKey = null
  day.releasedAt = null
  day.releaseSlots = []
  writes = 0
  const input = {
    revision: 2,
    periodStart: '2099-01-05',
    periodEnd: '2099-01-08',
    lines: [{ partNumber: 'PN-2', customerCollectQty: 10 }],
  }
  const preview = await calculateScheduledWeeklyPlanEditPreview('plan-1', input, undefined, client as never)

  try {
    await assert.rejects(
      editScheduledWeeklyPlanToQueue('plan-1', 'admin-1', 'Admin', {
        ...input,
        previewFingerprint: preview.previewFingerprint,
      }),
      WeeklyPlanScheduleReconciliationError,
    )
    assert.equal(writes, 0)
  } finally {
    Object.assign(day, saved)
  }
})
