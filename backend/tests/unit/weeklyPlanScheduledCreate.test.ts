import assert from 'node:assert/strict'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { after, before, test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'

const secret = 'weekly-plan-create-unit-test'
let storedPlans: any[] = []
let transactions = 0
let dayWrites = 0
let failOnDayWrite = 0
let scheduleCalls = 0
let transactionTail: Promise<void> = Promise.resolve()
let lastScheduleInput: { releaseKey: string; approvalReason?: string } | null = null
let editPreviewCalls = 0
let partLine = 'Robot G'
let transactionPartLine = 'Robot G'
let blockedCollectDate: string | null = null
let transactionErrors: Array<Error & {
  code?: string
  meta?: unknown
  commitBeforeThrow?: boolean
}> = []
type CreateReadBarrier = { remaining: number; promise: Promise<void>; release: () => void }
let concurrentCreateBarrier: CreateReadBarrier | null = null

function waitAtConcurrentCreateBarrier(): Promise<void> {
  const barrier = concurrentCreateBarrier
  if (!barrier) return Promise.resolve()
  barrier.remaining--
  if (barrier.remaining === 0) barrier.release()
  return barrier.promise
}

function createReadBarrier(count: number): CreateReadBarrier {
  let release = () => undefined
  const promise = new Promise<void>((resolve) => { release = resolve })
  return { remaining: count, promise, release }
}

function mockPublishedSchedule(plan: any, releaseBatch: string) {
  const details = plan.lines.flatMap((line: any) => line.days.map((day: any) => {
    const qty = day.customerCollectQty
    const date = day.collectDate.toISOString().slice(0, 10)
    const blocked = date === blockedCollectDate
    const units = Array.from({ length: qty / 10 }, (_, sequence) => ({
      shift: 1,
      sequence,
      pcs: 10,
      isPartial: false,
      durationSeconds: 300,
    }))
    Object.assign(day, {
      active: true,
      productionDate: day.collectDate,
      allocationStatus: blocked ? 'OVERLOAD' : 'OK',
      plannedQtyPcs: qty,
      backlogPcs: 0,
      partialPcs: 0,
      targetShift: 1,
      releaseKey: blocked ? null : `${releaseBatch}:${day.id}`,
      allocationSnapshot: {
        version: 2,
        planId: plan.id,
        dayId: day.id,
        lineId: line.id,
        partNumber: line.partNumber,
        line: line.line,
        model: line.model,
        process: 'Welding',
        type: 'Assy',
        collectDate: date,
        productionDate: date,
        allocationStatus: blocked ? 'OVERLOAD' : 'OK',
        qtyPerKanban: 10,
        allowPartialBoxes: false,
        roundedTargetPcs: qty,
        roundingPcs: 0,
        s1Pcs: qty,
        s2Pcs: 0,
        backlogPcs: 0,
        units,
      },
    })
    return {
      lineId: line.id,
      detail: {
        dayId: day.id,
        partNumber: line.partNumber,
        collectDate: date,
        productionDate: date,
        plannedQtyPcs: qty,
        backlogPcs: 0,
        releasedQty: blocked ? 0 : qty,
        shiftAllocations: blocked ? [] : [{ targetShift: 1, releasedQty: qty }],
        status: blocked ? 'blocked-overload' : qty > 0 ? 'success' : 'no-release-needed',
      },
    }
  })).sort((a: any, b: any) =>
    a.detail.collectDate.localeCompare(b.detail.collectDate) || a.lineId.localeCompare(b.lineId),
  ).map(({ detail }: { detail: unknown }) => detail)
  return {
    releasedDays: details.filter((detail: any) => detail.status === 'success').length,
    createdQueueItems: details.filter((detail: any) => detail.status !== 'blocked-overload')
      .reduce((sum: number, detail: any) => sum + detail.releasedQty / 10, 0),
    releaseBatch,
    details,
  }
}

const fixture = {
  user: {
    findUnique: async ({ where }: { where: { id: string } }) => ({
      id: where.id, role: 'admin', status: 'active', workAreas: [], partSkills: [], shiftMode: 'non_shift',
    }),
  },
  productionPart: {
    findMany: async ({ where }: { where: { partNumber: { in: string[] } } }) =>
      where.partNumber.in.map((partNumber) => ({
        partNumber,
        models: ['MODEL-1'],
        line: partNumber === 'PART-2' ? 'Robot H' : partLine,
        type: 'Assy',
        process: 'Welding',
        status: 'active',
        placeholder: false,
        packaging: 10,
        cycleTime: 30,
      })),
  },
  workArea: {
    findMany: async () => [
      { line: partLine, type: 'Assy', process: 'Welding' },
      { line: 'Robot H', type: 'Assy', process: 'Welding' },
    ],
  },
  appSetting: {
    findUnique: async () => ({ value: { workdays: [1, 2, 3, 4, 5], holidays: [] } }),
  },
  queueItem: {
    findMany: async ({ where }: { where: { weeklyPlanReleaseSlot: { planDay: { line: { planId: string } } } } }) => {
      const plan = storedPlans.find((item) => item.id === where.weeklyPlanReleaseSlot.planDay.line.planId)
      if (!plan) return []
      return plan.lines.flatMap((line: any) => line.days
        .filter((day: any) => day.releaseKey)
        .map((day: any) => ({
          id: `queue-${day.id}`,
          partNumber: line.partNumber,
          line: line.line,
          type: 'Assy',
          targetShift: day.targetShift,
          productionDate: day.productionDate,
          collectDate: day.collectDate,
        })))
    },
  },
  weeklyProductionPlan: {
    findUnique: async ({ where }: { where: { createRequestId: string } }) => {
      const plan = storedPlans.find((item) => item.createRequestId === where.createRequestId) ?? null
      await waitAtConcurrentCreateBarrier()
      return plan
    },
    findFirst: async () => null,
  },
  $transaction: async (operation: (tx: any) => Promise<unknown>) => {
    let releaseTransaction = () => undefined
    const previousTransaction = transactionTail
    transactionTail = new Promise<void>((resolve) => { releaseTransaction = resolve })
    await previousTransaction
    transactions++
    let nextPlan: any = null
    const tx = {
      weeklyProductionPlan: {
        findUnique: async ({ where }: { where: { createRequestId: string } }) => {
          return nextPlan?.createRequestId === where.createRequestId
            ? nextPlan
            : storedPlans.find((plan) => plan.createRequestId === where.createRequestId) ?? null
        },
        findFirst: async () => null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          nextPlan = { id: `plan-${transactions}`, ...data, lines: [] }
          return nextPlan
        },
        findUniqueOrThrow: async ({ where }: { where?: { id?: string } } = {}) =>
          nextPlan ?? storedPlans.find((plan) => plan.id === where?.id) ?? null,
        update: async ({ where, data }: { where?: { id?: string }; data: Record<string, unknown> }) => {
          const target = nextPlan ?? storedPlans.find((plan) => plan.id === where?.id)
          if (!target) throw new Error('plan not found')
          Object.assign(target, data)
          return target
        },
      },
      weeklyProductionPlanLine: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const partNumber = String(data.partNumber)
          const lineName = String(data.line)
          const line = {
            id: `line-${nextPlan.lines.length + 1}`,
            ...data,
            active: true,
            days: [],
            part: { partNumber, line: lineName, type: 'Assy', process: 'Welding', packaging: 10, cycleTime: 30, status: 'active' },
          }
          nextPlan.lines.push(line)
          return line
        },
      },
      weeklyProductionPlanDay: {
        createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
          for (const day of data) {
            dayWrites++
            if (failOnDayWrite && dayWrites === failOnDayWrite) throw new Error('simulated second-day failure')
            nextPlan.lines.at(-1).days.push({ id: `day-${dayWrites}`, ...day })
          }
        },
      },
      weeklyPlanHistoryEvent: { create: async () => ({ id: 'history' }) },
      productionPart: {
        findMany: async ({ where }: { where: { partNumber: { in: string[] } } }) =>
          where.partNumber.in.map((partNumber) => ({
            partNumber,
            models: ['MODEL-1'],
            line: transactionPartLine,
            type: 'Assy',
            process: 'Welding',
            status: 'active',
            placeholder: false,
            packaging: 10,
            cycleTime: 30,
          })),
      },
      workArea: {
        findMany: async () => [{ line: transactionPartLine, type: 'Assy', process: 'Welding' }],
      },
      appSetting: fixture.appSetting,
      $queryRaw: async () => [],
    }
    try {
      const result = await operation(tx)
      const transactionError = transactionErrors.shift()
      if (transactionError) {
        if (transactionError.commitBeforeThrow && nextPlan) storedPlans.push(nextPlan)
        throw transactionError
      }
      if (nextPlan) storedPlans.push(nextPlan)
      return result
    } finally {
      releaseTransaction()
    }
  },
}
Object.assign(globalThis, {
  weeklyPlanCreateFixture: fixture,
  weeklyPlanForceStaleEdit: false,
  weeklyPlanForceQueueConflict: false,
  weeklyPlanCreateNoUnits: false,
  weeklyPlanEditPreview: async () => {
    editPreviewCalls++
    return {
      previewFingerprint: 'b'.repeat(64),
      plan: {
        id: 'plan-1', planNumber: 'WPP-1', revision: 3, status: 'approved',
        hasOverload: false,
        lines: [{
          id: 'line-1', partNumber: 'PART-1', model: 'MODEL-1', line: 'Robot G',
          customerCollectQty: 80, active: true, part: { cycleTime: 30 },
          days: [{ id: 'day-1', collectDate: new Date('2026-12-21T00:00:00Z'), customerCollectQty: 80, active: true }],
        }],
      },
      weeklySummary: {},
      dailyAllocations: [],
      configWarnings: [],
      readinessDetails: [],
    }
  },
  weeklyPlanCreateSchedule: async (
    _planId: string,
    _userId: string,
    _userName: string,
    _input: { releaseKey: string; approvalReason?: string },
    tx?: any,
  ) => {
    scheduleCalls++
    lastScheduleInput = _input
    const plan = tx
      ? await tx.weeklyProductionPlan.update({ data: { status: 'approved', revision: 4 } })
      : storedPlans.find((item) => item.id === _planId)
    if (!plan) throw new Error('plan not found')
    return mockPublishedSchedule(plan, _input.releaseKey)
  },
})
const prismaMock = 'data:text/javascript,export const prisma = globalThis.weeklyPlanCreateFixture; export const Prisma = { JsonNull: null, TransactionIsolationLevel: { Serializable: "Serializable" } }; export class PrismaClient { constructor() { return prisma } }'
const serviceMock = 'data:text/javascript,export const calculatePlanProduction = async () => ({ previewFingerprint: "a".repeat(64) }); export const calculateScheduledWeeklyPlanEditPreview = (...args) => globalThis.weeklyPlanEditPreview(...args); export const editScheduledWeeklyPlanToQueue = async () => { if (globalThis.weeklyPlanForceStaleEdit) throw new WeeklyPlanPreviewStaleError(); if (globalThis.weeklyPlanForceQueueConflict) throw new WeeklyPlanQueueEditConflictError([{ code: "QUEUE_ITEM_LOCKED", queueItemId: "queue-1", partNumber: "PART-1", productionDate: "2026-12-21", targetShift: 1, message: "Kanban queue-1 sudah dimulai." }]); return { plan: {}, createdQueueItems: 1, archivedQueueItems: 0 } }; export const scheduleWeeklyPlanToQueue = (...args) => { if (globalThis.weeklyPlanCreateNoUnits) throw new Stage4ReleaseReadinessError(["NO_RELEASABLE_UNITS"]); return globalThis.weeklyPlanCreateSchedule(...args) }; export const persistProductionAllocation = async () => ({}); export class DuplicateAllocationError extends Error {}; export class AllocationPlanChangedError extends Error {}; export const dailyAllocationCapacitySummary = () => ({}); export const approveWeeklyPlan = async () => ({}); export const releasePlanToQueue = async () => ({}); export const getStage4PlanningConfig = async () => ({}); export const getStage4AllocationBlockers = () => []; export class Stage4ReleaseReadinessError extends Error { constructor(blockers) { super("not ready"); this.blockers = blockers } }; export class WeeklyPlanRevisionConflictError extends Error {}; export class WeeklyPlanPreviewStaleError extends Error {}; export class WeeklyPlanScheduleReplayConflictError extends Error {}; export class WeeklyPlanScheduleReconciliationError extends Error {}; export class WeeklyPlanScheduleConflictError extends Error {}; export class WeeklyPlanPartReadinessError extends Error {}; export class WeeklyPlanNumberImmutableError extends Error {}; export class WeeklyPlanQueueEditConflictError extends Error { constructor(blockers = []) { super("edit blocked"); this.blockers = blockers } }'
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/prisma.js')) return { url: prismaMock, shortCircuit: true }
    if (specifier === './productionPlanning.service.js') {
      return { url: serviceMock, shortCircuit: true }
    }
    if (specifier === '../config/env.js' && context.parentURL?.endsWith('/middleware/auth.ts')) {
      return { url: `data:text/javascript,export const env = { jwtSecret: '${secret}' }`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { default: router } = await import('../../src/modules/weekly-plan/weeklyPlanRoutes.js')
const app = express()
app.use(express.json())
app.use('/api/weekly-plan', router)
let server: ReturnType<typeof app.listen>
let baseUrl: string
let weeklyPlanBaseUrl: string
const previousGate = process.env.STAGE4_OPERATIONS_ENABLED

before(async () => {
  process.env.STAGE4_OPERATIONS_ENABLED = 'true'
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  baseUrl = `http://127.0.0.1:${address.port}/api/weekly-plan/scheduled`
  weeklyPlanBaseUrl = `http://127.0.0.1:${address.port}/api/weekly-plan`
})

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
  else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
  hook.deregister()
  Reflect.deleteProperty(globalThis, 'weeklyPlanCreateFixture')
  Reflect.deleteProperty(globalThis, 'weeklyPlanCreateSchedule')
  Reflect.deleteProperty(globalThis, 'weeklyPlanEditPreview')
  Reflect.deleteProperty(globalThis, 'weeklyPlanForceStaleEdit')
  Reflect.deleteProperty(globalThis, 'weeklyPlanForceQueueConflict')
  Reflect.deleteProperty(globalThis, 'weeklyPlanCreateNoUnits')
})

function editPreviewRequest() {
  return fetch(`${weeklyPlanBaseUrl}/plan-1/edit-preview`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
    },
    body: JSON.stringify({
      revision: 3,
      periodStart: '2026-12-21',
      periodEnd: '2026-12-24',
      lines: [{ partNumber: 'PART-1', customerCollectQty: 80 }],
    }),
  })
}

test('edit preview returns current fingerprint without writing a transaction', async () => {
  const transactionsBefore = transactions
  const callsBefore = editPreviewCalls
  const res = await editPreviewRequest()
  assert.equal(res.status, 200)
  assert.equal((await res.json()).previewFingerprint, 'b'.repeat(64))
  assert.equal(editPreviewCalls, callsBefore + 1)
  assert.equal(transactions, transactionsBefore)
})

test('edit preview rejects non-Robot G Assy parts before calculation', async () => {
  partLine = 'Robot H'
  try {
    const callsBefore = editPreviewCalls
    const res = await editPreviewRequest()
    assert.equal(res.status, 400)
    assert.equal(editPreviewCalls, callsBefore)
  } finally {
    partLine = 'Robot G'
  }
})

test('scheduled edit returns 409 when preview fingerprint is stale', async () => {
  Reflect.set(globalThis, 'weeklyPlanForceStaleEdit', true)
  try {
    const res = await fetch(`${weeklyPlanBaseUrl}/plan-1/scheduled`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
      },
      body: JSON.stringify({
        revision: 3,
        previewFingerprint: 'b'.repeat(64),
        periodStart: '2026-12-21',
        periodEnd: '2026-12-24',
        lines: [{ partNumber: 'PART-1', customerCollectQty: 80 }],
      }),
    })
    assert.equal(res.status, 409)
    assert.equal((await res.json()).code, 'WEEKLY_PLAN_PREVIEW_STALE')
  } finally {
    Reflect.set(globalThis, 'weeklyPlanForceStaleEdit', false)
  }
})

test('scheduled edit returns queue blocker details with 409', async () => {
  Reflect.set(globalThis, 'weeklyPlanForceQueueConflict', true)
  try {
    const res = await fetch(`${weeklyPlanBaseUrl}/plan-1/scheduled`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
      },
      body: JSON.stringify({
        revision: 3,
        previewFingerprint: 'b'.repeat(64),
        periodStart: '2026-12-21',
        periodEnd: '2026-12-24',
        lines: [{ partNumber: 'PART-1', customerCollectQty: 80 }],
      }),
    })
    const body = await res.json()
    assert.equal(res.status, 409)
    assert.equal(body.code, 'WEEKLY_PLAN_SCHEDULE_EDIT_CONFLICT')
    assert.deepEqual(body.blockers, [{
      code: 'QUEUE_ITEM_LOCKED',
      queueItemId: 'queue-1',
      partNumber: 'PART-1',
      productionDate: '2026-12-21',
      targetShift: 1,
      message: 'Kanban queue-1 sudah dimulai.',
    }])
  } finally {
    Reflect.set(globalThis, 'weeklyPlanForceQueueConflict', false)
  }
})

function createRequest(input: {
  requestId?: string
  quantity?: number
  planNumber?: string
  lines?: Array<{ partNumber: string; customerCollectQty: number }>
} = {}) {
  return fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
    },
    body: JSON.stringify({
      requestId: input.requestId ?? 'request-12345678',
      planNumber: input.planNumber,
      periodStart: '2026-12-21',
      periodEnd: '2026-12-24',
      lines: input.lines ?? [{ partNumber: 'PART-1', customerCollectQty: input.quantity ?? 80 }],
    }),
  })
}

function draftCreateRequest(partNumber = 'PART-1') {
  return fetch(weeklyPlanBaseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
    },
    body: JSON.stringify({
      planNumber: 'WPP-DRAFT-GUARD',
      periodStart: '2026-12-21',
      periodEnd: '2026-12-24',
      lines: [{ partNumber, customerCollectQty: 80 }],
    }),
  })
}

test('Robot G Assy draft create is blocked while Stage 4 is disabled without writes', async () => {
  process.env.STAGE4_OPERATIONS_ENABLED = 'false'
  const transactionsBefore = transactions
  const plansBefore = storedPlans.length
  try {
    const res = await draftCreateRequest()
    assert.equal(res.status, 423)
    assert.equal((await res.json()).code, 'STAGE4_OPERATIONS_DISABLED')
    assert.equal(transactions, transactionsBefore)
    assert.equal(storedPlans.length, plansBefore)
  } finally {
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
  }
})

test('Robot G Assy draft create is blocked while Stage 4 is enabled', async () => {
  const transactionsBefore = transactions
  const plansBefore = storedPlans.length
  const res = await draftCreateRequest()

  assert.equal(res.status, 409)
  assert.equal((await res.json()).code, 'WEEKLY_PLAN_PILOT_REQUIRES_SCHEDULED_CREATE')
  assert.equal(transactions, transactionsBefore)
  assert.equal(storedPlans.length, plansBefore)
})

test('one-click create commits schedule in one transaction and retry creates no duplicate plan', async () => {
  const first = await createRequest()
  assert.equal(first.status, 201)
  const firstBody = await first.json()
  assert.equal(firstBody.plan.status, 'approved')
  assert.equal(firstBody.schedule.createdQueueItems, 8)
  assert.equal(firstBody.plan.lines[0].days.length, 4)
  assert.equal(transactions, 1)
  assert.equal(dayWrites, 4)
  assert.equal(scheduleCalls, 1)

  const replay = await createRequest()
  assert.equal(replay.status, 200)
  const replayBody = await replay.json()
  assert.equal(replayBody.replayed, true)
  assert.deepEqual(replayBody.schedule, firstBody.schedule)
  assert.equal(transactions, 1)
  assert.equal(storedPlans.length, 1)
  assert.equal(scheduleCalls, 1)
  assert.equal(lastScheduleInput?.approvalReason, 'Admin menyetujui unit yang muat; backlog tetap tercatat.')
})

test('one-click scheduled create publishes queue events after commit', async () => {
  const { queueEventBus } = await import('../../src/shared/scanEvents.js')
  const events: Array<{
    kind: string
    id: string
    queueType: string
    partNumber: string
    line: string | null
    targetShift?: number | null
    targetDate?: string | null
  }> = []
  const unsubscribe = queueEventBus.subscribe((event) => events.push(event))
  try {
    const res = await createRequest({ requestId: 'request-queue-event-123' })
    assert.equal(res.status, 201)
    const body = await res.json()
    const plan = storedPlans.find((item) => item.id === body.plan.id)
    assert.ok(plan)
    const expected = plan.lines.flatMap((line: any) => line.days
      .filter((day: any) => day.releaseKey)
      .map((day: any) => ({
        partNumber: line.partNumber,
        line: line.line,
        targetShift: day.targetShift,
        targetDate: day.productionDate.toISOString().slice(0, 10),
      })))
    assert.ok(expected.length > 0)
    assert.equal(events.length, expected.length)
    for (const [index, event] of events.entries()) {
      assert.equal(event.kind, 'created')
      assert.equal(event.queueType, 'Assy')
      assert.equal(event.partNumber, expected[index].partNumber)
      assert.equal(event.line, expected[index].line)
      assert.equal(event.targetShift, expected[index].targetShift)
      assert.equal(event.targetDate, expected[index].targetDate)
    }
  } finally {
    unsubscribe()
  }
})

test('scheduled edit publishes updated queue events after commit', async () => {
  const { queueEventBus } = await import('../../src/shared/scanEvents.js')
  const created = await createRequest({ requestId: 'request-edit-event-123', quantity: 20 })
  assert.equal(created.status, 201)
  const plan = (await created.json()).plan
  const events: Array<{ kind: string; partNumber: string; line: string | null; targetDate?: string | null }> = []
  const unsubscribe = queueEventBus.subscribe((event) => events.push(event))
  try {
    const res = await fetch(`${weeklyPlanBaseUrl}/${plan.id}/scheduled`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
      },
      body: JSON.stringify({
        revision: 3,
        previewFingerprint: 'b'.repeat(64),
        periodStart: '2026-12-21',
        periodEnd: '2026-12-24',
        lines: [{ partNumber: 'PART-1', customerCollectQty: 20 }],
      }),
    })
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()))
    assert.ok(events.length > 0)
    for (const event of events) {
      assert.equal(event.kind, 'updated')
      assert.equal(event.partNumber, 'PART-1')
      assert.equal(event.line, 'Robot G')
      assert.ok(event.targetDate)
    }
  } finally {
    unsubscribe()
  }
})

test('schedule endpoint publishes created queue events after commit', async () => {
  const { queueEventBus } = await import('../../src/shared/scanEvents.js')
  const created = await createRequest({ requestId: 'request-schedule-event-123', quantity: 20 })
  assert.equal(created.status, 201)
  const plan = (await created.json()).plan
  const events: Array<{ kind: string; partNumber: string; line: string | null; targetDate?: string | null }> = []
  const unsubscribe = queueEventBus.subscribe((event) => events.push(event))
  try {
    const res = await fetch(`${weeklyPlanBaseUrl}/${plan.id}/schedule`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
      },
      body: JSON.stringify({
        expectedRevision: plan.revision,
        previewFingerprint: 'a'.repeat(64),
        releaseReason: 'Rencana dijadwalkan ulang.',
        releaseKey: 'SCHEDULE-EVENT-1',
      }),
    })
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()))
    assert.ok(events.length > 0)
    for (const event of events) {
      assert.equal(event.kind, 'created')
      assert.equal(event.partNumber, 'PART-1')
      assert.equal(event.line, 'Robot G')
      assert.ok(event.targetDate)
    }
  } finally {
    unsubscribe()
  }
})

test('committed scheduled create retries replay after Stage 4 is disabled', async () => {
  const transactionsBefore = transactions
  const scheduleCallsBefore = scheduleCalls
  const requestId = 'request-replay-disabled-123'
  const initial = await createRequest({ requestId })
  assert.equal(initial.status, 201)
  const transactionsAfterCreate = transactions
  const schedulesAfterCreate = scheduleCalls

  process.env.STAGE4_OPERATIONS_ENABLED = 'false'
  try {
    const res = await createRequest({ requestId })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.replayed, true)
    assert.equal(transactions, transactionsAfterCreate)
    assert.equal(scheduleCalls, schedulesAfterCreate)
  } finally {
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
  }
  assert.ok(transactions > transactionsBefore)
  assert.ok(scheduleCalls > scheduleCallsBefore)
})

test('scheduled create replay preserves overload details that were not released', async () => {
  const requestId = 'request-replay-overload-123'
  blockedCollectDate = '2026-12-24'
  try {
    const initial = await createRequest({ requestId })
    assert.equal(initial.status, 201)
    const initialBody = await initial.json()
    assert.equal(initialBody.schedule.details.at(-1).status, 'blocked-overload')

    blockedCollectDate = null
    const replay = await createRequest({ requestId })
    assert.equal(replay.status, 200)
    assert.deepEqual((await replay.json()).schedule, initialBody.schedule)
  } finally {
    blockedCollectDate = null
  }
})

test('scheduled create replay preserves date and line ordering across parts', async () => {
  const requestId = 'request-replay-order-123'
  const initial = await createRequest({
    requestId,
    lines: [
      { partNumber: 'PART-3', customerCollectQty: 80 },
      { partNumber: 'PART-1', customerCollectQty: 80 },
    ],
  })
  assert.equal(initial.status, 201)
  const initialBody = await initial.json()
  const storedPlan = storedPlans.find((plan) => plan.createRequestId === requestId)
  assert.ok(storedPlan)
  storedPlan.lines.reverse()

  const replay = await createRequest({
    requestId,
    lines: [
      { partNumber: 'PART-3', customerCollectQty: 80 },
      { partNumber: 'PART-1', customerCollectQty: 80 },
    ],
  })
  assert.equal(replay.status, 200)
  assert.deepEqual((await replay.json()).schedule, initialBody.schedule)
})

test('identical concurrent create requests return one scheduled plan', async () => {
  const plansBefore = storedPlans.length
  const schedulesBefore = scheduleCalls
  concurrentCreateBarrier = createReadBarrier(2)
  try {
    const responses = await Promise.all([
      createRequest({ requestId: 'request-concurrent-identical-123' }),
      createRequest({ requestId: 'request-concurrent-identical-123' }),
    ])

    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201])
    assert.equal(storedPlans.length, plansBefore + 1)
    assert.equal(scheduleCalls, schedulesBefore + 1)
  } finally {
    concurrentCreateBarrier = null
  }
})

test('reusing request id with changed demand conflicts without creating another plan', async () => {
  const transactionsBefore = transactions
  const plansBefore = storedPlans.length
  const res = await createRequest({ quantity: 90 })
  assert.equal(res.status, 409)
  assert.equal((await res.json()).code, 'WEEKLY_PLAN_CREATE_REPLAY_CONFLICT')
  assert.equal(transactions, transactionsBefore)
  assert.equal(storedPlans.length, plansBefore)
})

test('custom plan number uniqueness conflict returns 409 without committing a plan', async () => {
  transactionErrors.push(Object.assign(new Error('unique plan number'), {
    code: 'P2002',
    meta: { target: ['planNumber', 'revision'] },
  }))
  const plansBefore = storedPlans.length
  const res = await createRequest({
    requestId: 'request-number-conflict-123',
    planNumber: 'WPP-DUPLICATE',
  })

  assert.equal(res.status, 409)
  assert.equal((await res.json()).code, 'WEEKLY_PLAN_NUMBER_CONFLICT')
  assert.equal(storedPlans.length, plansBefore)
})

test('request ID uniqueness race replays the committed matching request', async () => {
  transactionErrors.push(Object.assign(new Error('unique request ID'), {
    code: 'P2002',
    meta: { target: ['createRequestId'] },
    commitBeforeThrow: true,
  }))
  const plansBefore = storedPlans.length
  const res = await createRequest({ requestId: 'request-p2002-replay-123' })
  const body = await res.json()

  assert.equal(res.status, 200)
  assert.equal(body.replayed, true)
  assert.equal(storedPlans.length, plansBefore + 1)
})

test('zero-unit create returns readiness blockers without committing a plan', async () => {
  Reflect.set(globalThis, 'weeklyPlanCreateNoUnits', true)
  const plansBefore = storedPlans.length
  const scheduleCallsBefore = scheduleCalls
  try {
    const res = await createRequest({ requestId: 'request-no-units-123' })
    const body = await res.json()
    assert.equal(res.status, 409)
    assert.equal(body.code, 'STAGE4_NOT_READY')
    assert.deepEqual(body.blockers, ['NO_RELEASABLE_UNITS'])
    assert.equal(storedPlans.length, plansBefore)
    assert.equal(scheduleCalls, scheduleCallsBefore)
  } finally {
    Reflect.set(globalThis, 'weeklyPlanCreateNoUnits', false)
  }
})

test('transient serializable conflict retries the whole scheduled create once', async () => {
  transactionErrors.push(Object.assign(new Error('serialization conflict'), { code: 'P2034' }))
  const plansBefore = storedPlans.length
  const transactionsBefore = transactions
  const res = await createRequest({ requestId: 'request-retry-serializable-123' })

  assert.equal(res.status, 201)
  assert.equal(transactions - transactionsBefore, 2)
  assert.equal(storedPlans.length, plansBefore + 1)
})

test('repeated serializable conflicts return actionable 409 without committing a plan', async () => {
  transactionErrors.push(
    Object.assign(new Error('serialization conflict'), { code: 'P2034' }),
    Object.assign(new Error('serialization conflict'), { code: 'P2034' }),
  )
  const plansBefore = storedPlans.length
  const res = await createRequest({ requestId: 'request-retry-exhausted-123' })

  assert.equal(res.status, 409)
  assert.equal((await res.json()).code, 'WEEKLY_PLAN_CREATE_CONFLICT')
  assert.equal(storedPlans.length, plansBefore)
})

test('failure while creating a later day rolls back before queue scheduling', async () => {
  dayWrites = 0
  failOnDayWrite = 2
  const plansBefore = storedPlans.length
  const scheduleCallsBefore = scheduleCalls
  const res = await createRequest({ requestId: 'request-failure-123' })
  failOnDayWrite = 0
  assert.equal(res.status, 500)
  assert.equal(storedPlans.length, plansBefore)
  assert.equal(scheduleCalls, scheduleCallsBefore)
})

test('scheduled create rejects Master Data that changed before transaction validation', async () => {
  transactionPartLine = 'Robot H'
  const plansBefore = storedPlans.length
  const scheduleCallsBefore = scheduleCalls
  try {
    const res = await createRequest({ requestId: 'request-master-change-123' })
    assert.equal(res.status, 400)
    assert.equal(storedPlans.length, plansBefore)
    assert.equal(scheduleCalls, scheduleCallsBefore)
  } finally {
    transactionPartLine = 'Robot G'
  }
})

test('non-pilot and mixed plans remain draft-creatable while Stage 4 is disabled', async () => {
  process.env.STAGE4_OPERATIONS_ENABLED = 'false'
  const transactionsBefore = transactions
  const plansBefore = storedPlans.length
  try {
    for (const [planNumber, lines] of [
      ['WPP-NON-PILOT-DRAFT', [{ partNumber: 'PART-2', customerCollectQty: 40 }]],
      ['WPP-MIXED-DRAFT', [
        { partNumber: 'PART-1', customerCollectQty: 80 },
        { partNumber: 'PART-2', customerCollectQty: 40 },
      ]],
    ] as const) {
      const res = await fetch(weeklyPlanBaseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt.sign({ sub: 'admin' }, secret)}`,
        },
        body: JSON.stringify({
          planNumber,
          periodStart: '2026-12-21',
          periodEnd: '2026-12-24',
          lines,
        }),
      })
      assert.equal(res.status, 201)
      assert.equal((await res.json()).status, 'draft')
    }
    assert.equal(transactions - transactionsBefore, 2)
    assert.equal(storedPlans.length - plansBefore, 2)
  } finally {
    process.env.STAGE4_OPERATIONS_ENABLED = 'true'
  }
})
