import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '../../shared/prisma.js'
import { weeklyPlanListWhere } from './weeklyPlanList.js'
import { weeklyPlanCreateFingerprint } from './weeklyPlanCreateIdempotency.js'
import { authenticate, type AuthenticatedRequest, requireRole } from '../../middleware/auth.js'
import {
  guardStage4Calculation,
  requestsStage4Overwrite,
  requestsStage4Persistence,
  requireStage4Operations,
  sendStage4NotReady,
  stage4ReadinessBlockers,
} from '../../middleware/stage4Operations.js'
import {
  collectDatesInPeriod,
  editCollectDates,
  distributeDays,
  hasPersistedAllocationData,
  lineMasterDataStatus,
  isEligibleWeeklyPlanPart,
  mapDailyCollectQuantities,
  weeklyPlanCreateSchema,
  weeklyPlanCancelSchema,
  weeklyPlanPatchSchema,
  type PlanCalendar,
  type WeeklyPlanCreateInput,
  type WeeklyPlanPatchInput,
} from './weeklyPlan.js'
import {
  calculatePlanProduction,
  persistProductionAllocation,
  DuplicateAllocationError,
  AllocationPlanChangedError,
  type DailyAllocation,
  dailyAllocationCapacitySummary,
  approveWeeklyPlan,
  releasePlanToQueue,
  getStage4PlanningConfig,
  getStage4AllocationBlockers,
  Stage4ReleaseReadinessError,
  scheduleWeeklyPlanToQueue,
  editScheduledWeeklyPlanToQueue,
  WeeklyPlanRevisionConflictError,
  WeeklyPlanPreviewStaleError,
  WeeklyPlanScheduleReplayConflictError,
  WeeklyPlanScheduleReconciliationError,
  WeeklyPlanNumberImmutableError,
  WeeklyPlanScheduleConflictError,
  WeeklyPlanQueueEditConflictError,
  WeeklyPlanPartReadinessError,
  calculateScheduledWeeklyPlanEditPreview,
  type PlanningResult,
} from './productionPlanning.service.js'
import { loadProductionCalendar } from '../../shared/productionCalendar.js'
import { lockWeeklyPlan, readReleaseSnapshot } from './weeklyPlanReleaseSnapshot.js'
import {
  appendWeeklyPlanHistoryEvent,
  createWeeklyPlanHistoryChanges,
  editWeeklyPlanHistoryChanges,
} from './weeklyPlanHistory.js'
import { deleteWeeklyPlanWithQueue } from './weeklyPlanDelete.js'
import { cancelWeeklyPlanWithQueue, WeeklyPlanQueueChangedError } from './weeklyPlanCancel.js'
import {
  cancelWeeklyPlanItems,
  WeeklyPlanCancelItemsConflictError,
} from './weeklyPlanCancelItems.js'
import { buildWeeklyPlanProgress, type QueueItemForProgress } from './weeklyPlanProgress.js'
import { publishQueueEventsForItems, type QueueEventKind } from '../../shared/scanEvents.js'

const router = Router()

router.use(authenticate)

async function publishWeeklyPlanQueueEvents(planId: string, kind: QueueEventKind) {
  try {
    const items = await prisma.queueItem.findMany({
      where: { weeklyPlanReleaseSlot: { planDay: { line: { planId } } } },
      select: {
        id: true,
        partNumber: true,
        line: true,
        type: true,
        targetShift: true,
        productionDate: true,
        collectDate: true,
      },
    })
    publishQueueEventsForItems(kind, items)
  } catch (error) {
    // The queue write already committed; keep the response successful and let polling retry.
    console.error('Failed to publish weekly plan queue events', error)
  }
}

async function getCalendar(client?: Prisma.TransactionClient): Promise<PlanCalendar> {
  const calendar = await loadProductionCalendar(client)
  return {
    workdays: calendar.workdays,
    holidays: calendar.holidays,
    workingOverrides: calendar.workingOverrides,
  }
}

type WeeklyPlanPart = {
  partNumber: string
  models: string[]
  line: string
  packaging: number | null
  cycleTime: number | null
}

class WeeklyPlanInputError extends Error {}

async function loadEligibleWeeklyPlanParts(
  tx: Prisma.TransactionClient,
  lines: WeeklyPlanCreateInput['lines'],
): Promise<Map<string, WeeklyPlanPart>> {
  const partNumbers = [...new Set(lines.map((line) => line.partNumber))].sort()
  for (const partNumber of partNumbers) {
    await tx.$queryRaw`SELECT "partNumber" FROM "ProductionPart" WHERE "partNumber" = ${partNumber} FOR UPDATE`
  }
  const parts = await tx.productionPart.findMany({ where: { partNumber: { in: partNumbers } } })
  const workAreas = parts.length === 0 ? [] : await tx.workArea.findMany({
    where: { OR: parts.map((part) => ({ line: part.line, type: part.type, process: part.process })) },
    select: { line: true, type: true, process: true },
  })
  const partMap = new Map(parts.map((part) => [part.partNumber, part]))
  for (const { partNumber } of lines) {
    const part = partMap.get(partNumber)
    if (!part) throw new WeeklyPlanInputError(`Part ${partNumber} not found.`)
    if (part.line !== 'Robot G' || !isEligibleWeeklyPlanPart(part, workAreas)) {
      throw new WeeklyPlanInputError(
        `Part ${partNumber} is not an eligible active Assy part with valid WorkArea and packaging.`,
      )
    }
  }
  return partMap
}

async function createWeeklyPlanInTransaction(
  tx: Prisma.TransactionClient,
  body: WeeklyPlanCreateInput,
  dates: string[],
  partMap: ReadonlyMap<string, WeeklyPlanPart>,
  creator: { id: string; name: string },
  idempotency?: { requestId: string; fingerprint: string },
) {
  const planNumber = body.planNumber?.trim() || generatePlanNumber()
  const plan = await tx.weeklyProductionPlan.create({
    data: {
      planNumber,
      revision: 1,
      periodStart: new Date(`${body.periodStart}T00:00:00.000Z`),
      periodEnd: new Date(`${body.periodEnd}T00:00:00.000Z`),
      workingDays: dates.length,
      status: 'draft',
      notes: body.notes ?? null,
      createdById: creator.id,
      createdByName: creator.name,
      ...(idempotency ? {
        createRequestId: idempotency.requestId,
        createRequestFingerprint: idempotency.fingerprint,
      } : {}),
    },
  })

  for (const line of body.lines) {
    const part = partMap.get(line.partNumber)!
    const qtyPerKanban = part.packaging ?? 1
    const masterData = lineMasterDataStatus(part.cycleTime)
    const { customerCollectQty, distributedDays } = getLineDemand(line, dates, qtyPerKanban)
    const createdLine = await tx.weeklyProductionPlanLine.create({
      data: {
        planId: plan.id,
        partNumber: part.partNumber,
        model: part.models[0] ?? '',
        line: part.line,
        customerCollectQty,
        qtyPerKanban,
        qtyPerKanbanSource: part.packaging ? 'packaging' : 'default',
        kanbanRequired: distributedDays.reduce((sum, day) => sum + day.plannedKanban, 0),
        remainderPcs: distributedDays.reduce((sum, day) => sum + day.partialPcs, 0),
        cycleTimeSeconds: part.cycleTime ?? null,
        cycleTimeUnit: 'seconds_per_piece',
        masterDataStatus: masterData.status,
        masterDataIssues: masterData.issues.length ? masterData.issues : Prisma.JsonNull,
      },
    })
    await tx.weeklyProductionPlanDay.createMany({
      data: distributedDays.map((day) => ({
        lineId: createdLine.id,
        collectDate: new Date(`${day.collectDate}T00:00:00.000Z`),
        customerCollectQty: day.customerCollectQty,
        plannedKanban: day.plannedKanban,
        partialPcs: day.partialPcs,
        cumulativeQty: day.cumulativeQty,
      })),
    })
  }

  const createdPlan = await tx.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: plan.id },
    include: {
      lines: {
        include: {
          days: { orderBy: { collectDate: 'asc' } },
          part: { select: { partNumber: true, line: true, type: true, packaging: true, cycleTime: true, status: true } },
        },
      },
    },
  })
  await appendWeeklyPlanHistoryEvent(tx, {
    planId: createdPlan.id,
    revision: createdPlan.revision,
    action: 'create',
    actorId: creator.id,
    actorName: creator.name,
    changes: createWeeklyPlanHistoryChanges(createdPlan),
  })
  return createdPlan
}

function generatePlanNumber(): string {
  const now = new Date()
  const year = now.getFullYear().toString().slice(-2)
  const month = (now.getMonth() + 1).toString().padStart(2, '0')
  const day = now.getDate().toString().padStart(2, '0')
  const random = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `WPP-${year}${month}${day}-${random}`
}

function getLineDemand(
  line: WeeklyPlanCreateInput['lines'][number],
  dates: string[],
  qtyPerKanban: number,
) {
  return 'days' in line
    ? mapDailyCollectQuantities(line.days, dates, qtyPerKanban)
    : {
        customerCollectQty: line.customerCollectQty,
        distributedDays: distributeDays(line.customerCollectQty, dates, qtyPerKanban),
      }
}

const scheduledCreateSchema = z.intersection(
  weeklyPlanCreateSchema,
  z.object({ requestId: z.string().trim().min(8).max(120) }),
)

class WeeklyPlanCreateReplayConflictError extends Error {}
class WeeklyPlanNumberConflictError extends Error {}

async function runSerializableWithRetry<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? Reflect.get(error, 'code') : undefined
      if (code !== 'P2034' || attempt === 1) throw error
    }
  }
  throw new Error('Serializable transaction retry exhausted.')
}

type ScheduledCreateReplayDay = Parameters<typeof readReleaseSnapshot>[0]
type ScheduledCreateReplayLine = ScheduledCreateReplayDay['line'] & {
  active: boolean
  days: Array<Omit<ScheduledCreateReplayDay, 'line'> & { active: boolean; releaseKey: string | null }>
}

function scheduledCreateReplay(plan: { createRequestId: string | null; lines: ScheduledCreateReplayLine[] }) {
  const releaseKey = `CREATE-${plan.createRequestId}`
  let createdQueueItems = 0
  const details = plan.lines.filter((line) => line.active).flatMap((line) =>
    line.days.filter((day) => day.active && (
      day.releaseKey === `${releaseKey}:${day.id}` || day.allocationStatus === 'OVERLOAD'
    )).map((day) => ({ day, line })),
  ).sort((a, b) =>
    a.day.collectDate.getTime() - b.day.collectDate.getTime() ||
    a.day.lineId.localeCompare(b.day.lineId),
  ).map(({ day, line }) => {
      const snapshot = readReleaseSnapshot({ ...day, line })
      if (!snapshot) throw new Error(`Released allocation snapshot is invalid for day ${day.id}.`)
      const plannedQtyPcs = snapshot.s1Pcs + snapshot.s2Pcs
      const released = day.releaseKey === `${releaseKey}:${day.id}`
      if (released) createdQueueItems += snapshot.units.length
      return {
        dayId: day.id,
        partNumber: snapshot.partNumber,
        collectDate: snapshot.collectDate,
        productionDate: snapshot.productionDate,
        plannedQtyPcs,
        backlogPcs: snapshot.backlogPcs ?? day.backlogPcs ?? 0,
        releasedQty: released ? plannedQtyPcs : 0,
        shiftAllocations: released
          ? ([1, 2] as const)
            .map((targetShift) => ({
              targetShift,
              releasedQty: targetShift === 1 ? snapshot.s1Pcs : snapshot.s2Pcs,
            }))
            .filter((entry) => entry.releasedQty > 0)
          : [],
        status: released
          ? plannedQtyPcs > 0 ? 'success' as const : 'no-release-needed' as const
          : 'blocked-overload' as const,
      }
  })
  return {
    ok: true as const,
    replayed: true,
    plan,
    schedule: {
      releasedDays: details.filter((detail) => detail.status === 'success').length,
      createdQueueItems,
      releaseBatch: releaseKey,
      details,
    },
  }
}

router.post('/scheduled', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { requestId, ...input } = scheduledCreateSchema.parse(req.body)
    const body = input as WeeklyPlanCreateInput
    const fingerprint = weeklyPlanCreateFingerprint(body)
    const existing = await prisma.weeklyProductionPlan.findUnique({
      where: { createRequestId: requestId },
      include: { lines: { include: { days: true, part: true } } },
    })
    if (existing) {
      if (existing.createRequestFingerprint !== fingerprint) {
        return res.status(409).json({
          code: 'WEEKLY_PLAN_CREATE_REPLAY_CONFLICT',
          message: 'Request ID sudah digunakan untuk input rencana yang berbeda.',
        })
      }
      return res.json(scheduledCreateReplay(existing))
    }
    if (process.env.STAGE4_OPERATIONS_ENABLED !== 'true') {
      return res.status(423).json({
        code: 'STAGE4_OPERATIONS_DISABLED',
        message: 'Operasi Stage 4 belum diaktifkan.',
      })
    }
    const readinessBlockers = stage4ReadinessBlockers()
    if (readinessBlockers.length > 0) return sendStage4NotReady(res, readinessBlockers)

    const result = await runSerializableWithRetry(async (tx) => {
      const replay = await tx.weeklyProductionPlan.findUnique({
        where: { createRequestId: requestId },
        include: { lines: { include: { days: true, part: true } } },
      })
      if (replay) {
        if (replay.createRequestFingerprint !== fingerprint) throw new WeeklyPlanCreateReplayConflictError()
        return { replayed: true as const, plan: replay, schedule: null }
      }
      const calendar = await getCalendar(tx)
      const dates = collectDatesInPeriod(calendar, body.periodStart, body.periodEnd)
      if (dates.length === 0) throw new WeeklyPlanInputError('No working days in the selected period.')
      const partMap = await loadEligibleWeeklyPlanParts(tx, body.lines)
      const planNumber = body.planNumber?.trim()
      if (planNumber && await tx.weeklyProductionPlan.findFirst({
        where: { planNumber, revision: 1 },
        select: { id: true },
      })) throw new WeeklyPlanNumberConflictError()

      const created = await createWeeklyPlanInTransaction(
        tx,
        body,
        dates,
        partMap,
        { id: req.user!.id, name: req.user!.name },
        { requestId, fingerprint },
      )
      const preview = await calculatePlanProduction(created.id, req.user!.id, {}, undefined, tx)
      const schedule = await scheduleWeeklyPlanToQueue(
        created.id,
        req.user!.id,
        req.user!.name,
        {
          expectedRevision: created.revision,
          previewFingerprint: preview.previewFingerprint,
          releaseReason: 'Rencana dibuat dan dijadwalkan.',
          approvalReason: 'Admin menyetujui unit yang muat; backlog tetap tercatat.',
          releaseKey: `CREATE-${requestId}`,
        },
        tx,
      )
      const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
        where: { id: created.id },
        include: { lines: { include: { days: true, part: true } } },
      })
      return { replayed: false as const, plan, schedule }
    })

    if (result.replayed) return res.json(scheduledCreateReplay(result.plan))
    if (result.schedule.createdQueueItems > 0) {
      await publishWeeklyPlanQueueEvents(result.plan.id, 'created')
    }
    return res.status(201).json({ ok: true, replayed: false, plan: result.plan, schedule: result.schedule })
  } catch (error) {
    if (error instanceof WeeklyPlanCreateReplayConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_CREATE_REPLAY_CONFLICT',
        message: 'Request ID sudah digunakan untuk input rencana yang berbeda.',
      })
    }
    if (error instanceof WeeklyPlanInputError) {
      return res.status(400).json({ message: error.message })
    }
    if (error instanceof WeeklyPlanNumberConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_NUMBER_CONFLICT',
        message: 'Plan number already exists. Provide a custom one or retry.',
      })
    }
    if (error instanceof Stage4ReleaseReadinessError) return sendStage4NotReady(res, error.blockers)
    if (error instanceof WeeklyPlanRevisionConflictError || error instanceof WeeklyPlanPreviewStaleError) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_PREVIEW_STALE', message: error.message })
    }
    if (error instanceof WeeklyPlanScheduleConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_CONFLICT',
        partNumber: error.partNumber,
        productionDate: error.productionDate,
        shift: error.shift,
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanScheduleReconciliationError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_RECONCILIATION_REQUIRED',
        message: error.message,
      })
    }
    const code = error && typeof error === 'object' && 'code' in error ? Reflect.get(error, 'code') : undefined
    if (code === 'P2002' || code === 'P2034') {
      const meta = error && typeof error === 'object' && 'meta' in error ? Reflect.get(error, 'meta') : undefined
      const target = meta && typeof meta === 'object' && 'target' in meta ? Reflect.get(meta, 'target') : undefined
      const numberConflict = code === 'P2002' && (
        (Array.isArray(target) && target.includes('planNumber')) ||
        (typeof target === 'string' && target.includes('WeeklyProductionPlan_planNumber_key'))
      )
      if (numberConflict) {
        return res.status(409).json({
          code: 'WEEKLY_PLAN_NUMBER_CONFLICT',
          message: 'Plan number already exists. Provide a custom one or retry.',
        })
      }
      try {
        const replay = await prisma.weeklyProductionPlan.findUnique({
          where: { createRequestId: String(req.body?.requestId ?? '').trim() },
          include: { lines: { include: { days: true, part: true } } },
        })
        if (replay && replay.createRequestFingerprint === weeklyPlanCreateFingerprint(
          (({ requestId: _requestId, ...body }) => body)(scheduledCreateSchema.parse(req.body)) as WeeklyPlanCreateInput,
        )) return res.json(scheduledCreateReplay(replay))
        if (replay) return res.status(409).json({
          code: 'WEEKLY_PLAN_CREATE_REPLAY_CONFLICT',
          message: 'Request ID sudah digunakan untuk input rencana yang berbeda.',
        })
      } catch (replayError) {
        next(replayError)
        return
      }
      if (code === 'P2034') {
        return res.status(409).json({
          code: 'WEEKLY_PLAN_CREATE_CONFLICT',
          message: 'Jadwal berubah saat dibuat. Muat ulang data dan coba lagi.',
        })
      }
    }
    next(error)
  }
})

router.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const page = Math.max(Number(req.query.page) || 1, 1)
    const take = Math.max(1, Math.min(Number(req.query.take) || 20, 100))
    const skip = (page - 1) * take

    if (status && !['active', 'draft', 'approved', 'released', 'cancelled', 'history'].includes(status)) {
      return res.status(400).json({ message: 'Invalid weekly plan status.' })
    }
    const where = weeklyPlanListWhere(status, typeof req.query.search === 'string' ? req.query.search : '')
    const [plans, total] = await Promise.all([
      prisma.weeklyProductionPlan.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          lines: {
            include: { days: true },
          },
        },
      }),
      prisma.weeklyProductionPlan.count({ where }),
    ])

    res.json({
      data: plans,
      page,
      take,
      total,
      totalPages: Math.ceil(total / take),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/operations-status', (_req, res) => {
  res.json({ operationsEnabled: process.env.STAGE4_OPERATIONS_ENABLED === 'true' })
})

router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const plan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: String(req.params.id) },
      include: {
        lines: {
          include: {
            days: { orderBy: { collectDate: 'asc' } },
            part: { select: { partNumber: true, line: true, type: true, packaging: true, cycleTime: true, status: true } },
          },
        },
      },
    })
    if (!plan) return res.status(404).json({ message: 'Weekly production plan not found.' })
    res.json(plan)
  } catch (error) {
    next(error)
  }
})

router.get('/:id/progress', requireRole('admin', 'leader'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const plan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: String(req.params.id) },
      select: {
        id: true,
        status: true,
        lines: {
          select: {
            active: true,
            days: {
              select: {
                active: true,
                releaseKey: true,
                releasedAt: true,
                releaseSlots: {
                  select: {
                    queueItems: {
                      select: {
                        id: true,
                        no: true,
                        partNumber: true,
                        model: true,
                        line: true,
                        targetShift: true,
                        productionDate: true,
                        taken: true,
                        printedQty: true,
                        printedKanbans: true,
                        printStatus: true,
                        status: true,
                        archived: true,
                        stock: true,
                        scanEventId: true,
                        kanbanId: true,
                        collectPlanId: true,
                        kanban: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    })
    if (!plan) return res.status(404).json({ message: 'Plan not found.' })

    const queueItems: QueueItemForProgress[] = plan.lines.flatMap((line) =>
      line.days.flatMap((day) =>
        day.releaseSlots.flatMap((slot) => slot.queueItems))).map((item) => ({
      id: item.id,
      no: item.no,
      partNumber: item.partNumber,
      model: item.model,
      line: item.line,
      targetShift: item.targetShift,
      productionDate: item.productionDate,
      taken: item.taken,
      printedQty: item.printedQty,
      printedKanbans: item.printedKanbans,
      printStatus: item.printStatus,
      status: item.status,
      archived: item.archived,
      stock: item.stock,
      scanEventId: item.scanEventId,
      kanbanId: item.kanbanId,
      collectPlanId: item.collectPlanId,
      kanban: item.kanban,
    }))

    const released = plan.status === 'approved' && plan.lines.some((line) =>
      line.active !== false && line.days.some((day) =>
        day.active !== false && (day.releaseKey !== null || day.releasedAt !== null)))
    res.json(buildWeeklyPlanProgress(plan.id, released, queueItems))
  } catch (error) {
    next(error)
  }
})

router.get('/:id/history', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const planId = String(req.params.id)
    const plan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: planId },
      select: { id: true },
    })
    if (!plan) return res.status(404).json({ message: 'Weekly production plan not found.' })

    const requestedPage = Number(req.query.page)
    const requestedTake = Number(req.query.take)
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
    const take = Number.isSafeInteger(requestedTake) && requestedTake > 0
      ? Math.min(requestedTake, 100)
      : 20
    const [items, total] = await Promise.all([
      prisma.weeklyPlanHistoryEvent.findMany({
        where: { planId },
        orderBy: { revision: 'desc' },
        skip: (page - 1) * take,
        take,
      }),
      prisma.weeklyPlanHistoryEvent.count({ where: { planId } }),
    ])

    res.json({ items, page, take, total })
  } catch (error) {
    next(error)
  }
})

router.get('/:id/eligible-operators', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const plan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: String(req.params.id) },
      select: {
        lines: {
          where: { active: true },
          select: {
            active: true,
            partNumber: true,
            line: true,
            part: { select: { type: true } },
          },
        },
      },
    })
    if (!plan) return res.status(404).json({ message: 'Weekly production plan not found.' })

    const partNumbers = [...new Set(plan.lines
      .filter((line) => line.line === 'Robot G' && line.part.type === 'Assy')
      .map((line) => line.partNumber))].sort()
    const skills = partNumbers.length === 0 ? [] : await prisma.userPartSkill.findMany({
      where: {
        partNumber: { in: partNumbers },
        user: { role: 'operator_assy', status: 'active' },
      },
      select: {
        partNumber: true,
        user: { select: { id: true, name: true } },
      },
    })
    const operatorsByPart = new Map(partNumbers.map((partNumber) => [
      partNumber,
      [] as Array<{ id: string; name: string }>,
    ]))
    for (const skill of skills) {
      operatorsByPart.get(skill.partNumber)?.push(skill.user)
    }

    res.json({
      items: partNumbers.map((partNumber) => ({
        partNumber,
        operators: (operatorsByPart.get(partNumber) ?? []).sort((a, b) =>
          a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
        ),
      })),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = weeklyPlanCreateSchema.parse(req.body) as WeeklyPlanCreateInput
    const calendar = await getCalendar()

    const dates = collectDatesInPeriod(calendar, body.periodStart, body.periodEnd)
    if (dates.length === 0) {
      return res.status(400).json({ message: 'No working days in the selected period.' })
    }

    const partNumbers = body.lines.map((line) => line.partNumber)
    const parts = await prisma.productionPart.findMany({
      where: { partNumber: { in: partNumbers } },
    })
    const partMap = new Map(parts.map((p) => [p.partNumber, p]))
    const workAreas = parts.length === 0 ? [] : await prisma.workArea.findMany({
      where: { OR: parts.map((part) => ({ line: part.line, type: part.type, process: part.process })) },
      select: { line: true, type: true, process: true },
    })

    for (const line of body.lines) {
      const part = partMap.get(line.partNumber)
      if (!part) {
        return res.status(400).json({ message: `Part ${line.partNumber} not found.` })
      }
      if (!isEligibleWeeklyPlanPart(part, workAreas)) {
        return res.status(400).json({
          message: `Part ${line.partNumber} is not an eligible active Assy part with valid WorkArea and packaging.`,
        })
      }
    }

    const isRobotGPilot = body.lines.length > 0 && body.lines.every((line) => {
      const part = partMap.get(line.partNumber)
      return part?.line === 'Robot G' && part.type === 'Assy'
    })
    if (isRobotGPilot) {
      if (process.env.STAGE4_OPERATIONS_ENABLED !== 'true') {
        return res.status(423).json({
          code: 'STAGE4_OPERATIONS_DISABLED',
          message: 'Operasi Stage 4 belum diaktifkan. Rencana Robot G Assy tidak dapat disimpan sebagai draft.',
        })
      }
      return res.status(409).json({
        code: 'WEEKLY_PLAN_PILOT_REQUIRES_SCHEDULED_CREATE',
        message: 'Rencana Robot G Assy harus dibuat melalui penjadwalan satu klik.',
      })
    }

    if (body.planNumber?.trim() && await prisma.weeklyProductionPlan.findFirst({
      where: { planNumber: body.planNumber.trim(), revision: 1 } satisfies Prisma.WeeklyProductionPlanWhereInput,
    })) {
      return res.status(409).json({ message: 'Plan number already exists. Provide a custom one or retry.' })
    }

    const result = await prisma.$transaction((tx) => createWeeklyPlanInTransaction(
      tx, body, dates, partMap, { id: req.user!.id, name: req.user!.name },
    ))

    res.status(201).json(result)
  } catch (error) {
    next(error)
  }
})

router.patch('/:id', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = weeklyPlanPatchSchema.parse(req.body) as WeeklyPlanPatchInput
    const calendar = await getCalendar()

    const existingPlan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: String(req.params.id) },
      include: { lines: { include: { days: true } } },
    })
    if (!existingPlan) return res.status(404).json({ message: 'Weekly production plan not found.' })
    const dates = editCollectDates(
      calendar, body.periodStart, body.periodEnd,
      existingPlan.periodStart.toISOString().slice(0, 10),
      existingPlan.periodEnd.toISOString().slice(0, 10),
      existingPlan.lines.flatMap((line) => line.days.map((day) => day.collectDate.toISOString().slice(0, 10))),
    )
    if (dates.length === 0) {
      return res.status(400).json({ message: 'No working days in the selected period.' })
    }
    if (existingPlan.revision !== body.revision) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_REVISION_CONFLICT',
        message: 'Weekly plan changed. Reload the latest plan before saving.',
      })
    }
    if (existingPlan.status !== 'draft') {
      return res.status(400).json({ message: 'Only draft plans can be edited.' })
    }
    if (hasPersistedAllocationData(existingPlan.lines.flatMap((line) => line.days))) {
      return res.status(409).json({
        message: 'Draft plan has persisted allocation or release data and cannot be edited.',
      })
    }

    const partNumbers = body.lines.map((line) => line.partNumber)
    const parts = await prisma.productionPart.findMany({
      where: { partNumber: { in: partNumbers } },
    })
    const partMap = new Map(parts.map((p) => [p.partNumber, p]))
    const workAreas = parts.length === 0 ? [] : await prisma.workArea.findMany({
      where: { OR: parts.map((part) => ({ line: part.line, type: part.type, process: part.process })) },
      select: { line: true, type: true, process: true },
    })

    for (const line of body.lines) {
      const part = partMap.get(line.partNumber)
      if (!part) {
        return res.status(400).json({ message: `Part ${line.partNumber} not found.` })
      }
      const legacySavedLine = existingPlan.lines.find((savedLine) =>
        savedLine.partNumber === part.partNumber && savedLine.line === 'Robot G')
      const unchangedRobotGLegacy = !!legacySavedLine
      if (!unchangedRobotGLegacy && !isEligibleWeeklyPlanPart(part, workAreas)) {
        return res.status(400).json({
          message: `Part ${line.partNumber} is not an eligible active Assy part with valid WorkArea and packaging.`,
        })
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockWeeklyPlan(tx, existingPlan.id)
      const current = await tx.weeklyProductionPlan.findUnique({
        where: { id: existingPlan.id },
        include: { lines: { include: { days: true } } },
      })
      if (current && current.revision !== body.revision) {
        return { revisionConflict: true as const }
      }
      if (!current || current.status !== 'draft' ||
          hasPersistedAllocationData(current.lines.flatMap((line) => line.days))) {
        return null
      }
      await tx.weeklyProductionPlanDay.deleteMany({
        where: { line: { planId: existingPlan.id } },
      })
      await tx.weeklyProductionPlanLine.deleteMany({ where: { planId: existingPlan.id } })

      for (const line of body.lines) {
        const part = partMap.get(line.partNumber)!
        const legacySavedLine = current.lines.find((savedLine) =>
          savedLine.partNumber === part.partNumber && savedLine.line === 'Robot G')
        const preserveRobotGSnapshot = legacySavedLine
        const qtyPerKanban = preserveRobotGSnapshot?.qtyPerKanban ?? part.packaging ?? 1
        const masterData = preserveRobotGSnapshot
          ? { status: preserveRobotGSnapshot.masterDataStatus as 'OK' | 'MASTER_DATA_MISSING', issues: Array.isArray(preserveRobotGSnapshot.masterDataIssues) ? preserveRobotGSnapshot.masterDataIssues as string[] : [] }
          : lineMasterDataStatus(part.cycleTime)

        const { customerCollectQty, distributedDays } = getLineDemand(line, dates, qtyPerKanban)
        const totalKanban = distributedDays.reduce((sum, day) => sum + day.plannedKanban, 0)
        const remainderPcs = distributedDays.reduce((sum, day) => sum + day.partialPcs, 0)

        const createdLine = await tx.weeklyProductionPlanLine.create({
          data: {
            planId: existingPlan.id,
            partNumber: part.partNumber,
            model: preserveRobotGSnapshot ? preserveRobotGSnapshot.model : part.models[0] ?? '',
            line: preserveRobotGSnapshot ? preserveRobotGSnapshot.line : part.line,
            customerCollectQty,
            qtyPerKanban,
            qtyPerKanbanSource: preserveRobotGSnapshot
              ? preserveRobotGSnapshot.qtyPerKanbanSource
              : part.packaging ? 'packaging' : 'default',
            kanbanRequired: totalKanban,
            remainderPcs,
            cycleTimeSeconds: preserveRobotGSnapshot ? preserveRobotGSnapshot.cycleTimeSeconds : part.cycleTime ?? null,
            cycleTimeUnit: 'seconds_per_piece',
            masterDataStatus: masterData.status,
            masterDataIssues: masterData.issues.length ? masterData.issues : Prisma.JsonNull,
          },
        })

        await tx.weeklyProductionPlanDay.createMany({
          data: distributedDays.map((day) => ({
            lineId: createdLine.id,
            collectDate: new Date(`${day.collectDate}T00:00:00.000Z`),
            customerCollectQty: day.customerCollectQty,
            plannedKanban: day.plannedKanban,
            partialPcs: day.partialPcs,
            cumulativeQty: day.cumulativeQty,
          })),
        })
      }

      await tx.weeklyProductionPlan.update({
        where: { id: existingPlan.id },
        data: {
          periodStart: new Date(`${body.periodStart}T00:00:00.000Z`),
          periodEnd: new Date(`${body.periodEnd}T00:00:00.000Z`),
          workingDays: dates.length,
          notes: body.notes ?? null,
          revision: { increment: 1 },
        },
      })

      const plan = await tx.weeklyProductionPlan.findUnique({
        where: { id: existingPlan.id },
        include: {
          lines: {
            include: {
              days: { orderBy: { collectDate: 'asc' } },
              part: { select: { partNumber: true, line: true, type: true, packaging: true, cycleTime: true, status: true } },
            },
          },
        },
      })
      if (!plan) throw new Error('Weekly production plan disappeared during edit.')
      await appendWeeklyPlanHistoryEvent(tx, {
        planId: plan.id,
        revision: plan.revision,
        action: 'edit',
        actorId: req.user!.id,
        actorName: req.user!.name,
        changes: editWeeklyPlanHistoryChanges(current, plan),
      })
      return { revisionConflict: false as const, plan }
    })

    if (result?.revisionConflict) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_REVISION_CONFLICT',
        message: 'Weekly plan changed. Reload the latest plan before saving.',
      })
    }
    if (!result) return res.status(409).json({ message: 'Weekly plan changed while editing. Reload the draft.' })
    res.json(result.plan)
  } catch (error) {
    next(error)
  }
})

router.post('/:id/edit-preview', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = weeklyPlanPatchSchema.parse(req.body) as WeeklyPlanPatchInput
    const parts = await prisma.productionPart.findMany({
      where: { partNumber: { in: input.lines.map((line) => line.partNumber) } },
    })
    const workAreas = parts.length === 0 ? [] : await prisma.workArea.findMany({
      where: { OR: parts.map((part) => ({ line: part.line, type: part.type, process: part.process })) },
      select: { line: true, type: true, process: true },
    })
    const partMap = new Map(parts.map((part) => [part.partNumber, part]))
    for (const line of input.lines) {
      const part = partMap.get(line.partNumber)
      if (!part) return res.status(400).json({ message: `Part ${line.partNumber} not found.` })
      if (part.line !== 'Robot G' || !isEligibleWeeklyPlanPart(part, workAreas)) {
        return res.status(400).json({
          message: `Part ${line.partNumber} is not an eligible active Assy part with valid WorkArea and packaging.`,
        })
      }
    }

    const result = await calculateScheduledWeeklyPlanEditPreview(String(req.params.id), input)
    const operationsEnabled = process.env.STAGE4_OPERATIONS_ENABLED === 'true'
    const blockers = stage4ReadinessBlockers([
      ...getStage4AllocationBlockers(result.dailyAllocations, result.configWarnings),
      ...(operationsEnabled ? [] : ['STAGE4_OPERATIONS_DISABLED: Operasi Stage 4 belum diaktifkan.']),
    ])
    res.json(serializePlanningResult(
      result,
      blockers,
      [
        ...result.readinessDetails,
        ...(operationsEnabled ? [] : [{ code: 'STAGE4_OPERATIONS_DISABLED' as const }]),
      ],
    ))
  } catch (error) {
    if (error instanceof WeeklyPlanPartReadinessError) {
      return res.status(400).json({ code: 'WEEKLY_PLAN_PART_NOT_READY', message: error.message })
    }
    if (error instanceof WeeklyPlanRevisionConflictError) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_REVISION_CONFLICT', message: error.message })
    }
    if (error instanceof Error && error.message.includes('Only scheduled plans can be edited')) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_EDIT_SCOPE_INVALID', message: error.message })
    }
    if (error instanceof Error && error.message.includes('Only Robot G Assy plans can be edited')) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_EDIT_SCOPE_INVALID', message: error.message })
    }
    next(error)
  }
})

const scheduledEditSchema = z.intersection(
  weeklyPlanPatchSchema,
  z.object({ previewFingerprint: z.string().regex(/^[a-f0-9]{64}$/) }),
)

router.patch('/:id/scheduled', requireRole('admin'), requireStage4Operations, async (req: AuthenticatedRequest, res, next) => {
  try {
    const input = scheduledEditSchema.parse(req.body)
    const parts = await prisma.productionPart.findMany({
      where: { partNumber: { in: input.lines.map((line) => line.partNumber) } },
    })
    const workAreas = parts.length === 0 ? [] : await prisma.workArea.findMany({
      where: { OR: parts.map((part) => ({ line: part.line, type: part.type, process: part.process })) },
      select: { line: true, type: true, process: true },
    })
    const partMap = new Map(parts.map((part) => [part.partNumber, part]))
    for (const line of input.lines) {
      const part = partMap.get(line.partNumber)
      if (!part) return res.status(400).json({ message: `Part ${line.partNumber} not found.` })
      if (part.line !== 'Robot G' || !isEligibleWeeklyPlanPart(part, workAreas)) {
        return res.status(400).json({
          message: `Part ${line.partNumber} is not an eligible active Assy part with valid WorkArea and packaging.`,
        })
      }
    }

    const result = await editScheduledWeeklyPlanToQueue(
      String(req.params.id),
      req.user!.id,
      req.user!.name,
      input,
    )
    if (result.createdQueueItems > 0 || result.archivedQueueItems > 0) {
      await publishWeeklyPlanQueueEvents(String(req.params.id), 'updated')
    }
    res.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof WeeklyPlanNumberImmutableError) {
      return res.status(400).json({
        code: 'WEEKLY_PLAN_NUMBER_IMMUTABLE',
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanPartReadinessError) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_PART_NOT_READY', message: error.message })
    }
    if (error instanceof WeeklyPlanQueueEditConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_EDIT_CONFLICT',
        message: error.message,
        blockers: error.blockers,
      })
    }
    if (error instanceof WeeklyPlanScheduleConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_CONFLICT',
        partNumber: error.partNumber,
        productionDate: error.productionDate,
        shift: error.shift,
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanScheduleReconciliationError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_RECONCILIATION_REQUIRED',
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanRevisionConflictError) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_REVISION_CONFLICT', message: error.message })
    }
    if (error instanceof WeeklyPlanPreviewStaleError) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_PREVIEW_STALE', message: error.message })
    }
    if (error instanceof Stage4ReleaseReadinessError) return sendStage4NotReady(res, error.blockers)
    if (error instanceof Error && error.message.includes('Only scheduled plans can be edited')) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_EDIT_SCOPE_INVALID', message: error.message })
    }
    if (error instanceof Error && error.message.includes('Only Robot G Assy plans can be edited')) {
      return res.status(409).json({ code: 'WEEKLY_PLAN_EDIT_SCOPE_INVALID', message: error.message })
    }
    next(error)
  }
})

function serializePlanningResult(
  result: PlanningResult,
  readinessBlockers: string[],
  readinessDetails: unknown[],
  persistResult: { daysUpdated: number; hasOverload: boolean } | null = null,
) {
  return {
    previewFingerprint: result.previewFingerprint,
    operationalReady: readinessBlockers.length === 0,
    readinessBlockers,
    readinessDetails,
    persistResult,
    plan: {
      id: result.plan.id,
      planNumber: result.plan.planNumber,
      revision: result.plan.revision,
      status: result.plan.status,
      hasOverload: result.plan.hasOverload,
      lines: result.plan.lines.filter((line) => line.active).map((line) => ({
        id: line.id,
        partNumber: line.partNumber,
        model: line.model,
        line: line.line,
        customerCollectQty: line.customerCollectQty,
        cycleTimeSeconds: line.part.cycleTime ?? null,
        masterDataStatus: lineMasterDataStatus(line.part.cycleTime).status,
        days: line.days.filter((day) => day.active).map((day) => ({
          id: day.id,
          collectDate: day.collectDate.toISOString().slice(0, 10),
          customerCollectQty: day.customerCollectQty,
        })),
      })),
    },
    weeklySummary: result.weeklySummary,
    dailyAllocations: result.dailyAllocations.map((alloc) => ({
      collectDate: alloc.collectDate,
      productionDate: alloc.productionDate,
      totalMinutes: alloc.totalMinutes,
      overloadMinutes: alloc.overloadMinutes,
      allocationStatus: alloc.allocationStatus,
      warnings: alloc.warnings,
      masterDataIssues: alloc.masterDataIssues,
      ...dailyAllocationCapacitySummary(alloc),
      s1Units: alloc.s1Units.map((unit) => ({
        partNumber: unit.partNumber,
        sequence: unit.sequence,
        pcs: unit.pcs,
        durationMinutes: unit.durationMinutes,
        isPartial: unit.isPartial,
      })),
      s2Units: alloc.s2Units.map((unit) => ({
        partNumber: unit.partNumber,
        sequence: unit.sequence,
        pcs: unit.pcs,
        durationMinutes: unit.durationMinutes,
        isPartial: unit.isPartial,
      })),
      backlogUnits: alloc.backlogUnits.map((unit) => ({
        partNumber: unit.partNumber,
        sequence: unit.sequence,
        pcs: unit.pcs,
        durationMinutes: unit.durationMinutes,
        isPartial: unit.isPartial,
      })),
      partShiftAllocations: alloc.partShiftAllocations.map((allocation) => ({
        partNumber: allocation.partNumber,
        shift: allocation.shift,
        totalPcs: allocation.totalPcs,
        totalMinutes: allocation.totalMinutes,
        normalMinutes: allocation.normalMinutes,
        overtimeMinutes: allocation.overtimeMinutes,
      })),
      lines: alloc.lines.map((line) => ({
        lineId: line.lineId,
        partNumber: line.partNumber,
        roundedTargetPcs: line.roundedTargetPcs,
        roundingPcs: line.roundingPcs,
        plannedQtyPcs: line.plannedQtyPcs,
        totalMinutes: line.totalMinutes,
        cycleTimeSeconds: line.cycleTimeSeconds,
        masterDataStatus: line.masterDataStatus,
        s1Pcs: line.s1Pcs,
        s2Pcs: line.s2Pcs,
        backlogPcs: line.backlogPcs,
        qtyPerKanban: line.qtyPerKanban,
        fullKanbanCount: line.fullKanbanCount,
        partialKanbanCount: line.partialKanbanCount,
        packagingBacklogPcs: line.packagingBacklogPcs,
      })),
    })),
  }
}

router.post('/:id/calculate', requireRole('admin'), guardStage4Calculation, async (req: AuthenticatedRequest, res, next) => {
  try {
    const planId = String(req.params.id)
    const persist = requestsStage4Persistence(req.query)
    const allowPartialBoxes = req.query.allowPartialBoxes === '1'

    const { plan, previewFingerprint, dailyAllocations, weeklySummary, configWarnings, readinessDetails } = await calculatePlanProduction(
      planId,
      req.user!.id,
      { allowPartialBoxes },
    )

    // Persistence is explicit opt-in; duplicate protection rejects a silent
    // overwrite of an existing allocation (409).
    const overwrite = requestsStage4Overwrite(req.query)
    const operationsEnabled = process.env.STAGE4_OPERATIONS_ENABLED === 'true'
    const readinessBlockers = stage4ReadinessBlockers([
      ...getStage4AllocationBlockers(dailyAllocations, configWarnings),
      ...(operationsEnabled ? [] : ['STAGE4_OPERATIONS_DISABLED: Operasi Stage 4 belum diaktifkan.']),
    ])
    const responseReadinessDetails = [
      ...readinessDetails,
      ...(operationsEnabled ? [] : [{ code: 'STAGE4_OPERATIONS_DISABLED' as const }]),
    ]
    let persisted: { daysUpdated: number; hasOverload: boolean } | null = null
    if (persist) {
      if (readinessBlockers.length > 0) {
        return sendStage4NotReady(res, readinessBlockers)
      }
      try {
        persisted = await persistProductionAllocation(planId, dailyAllocations, {
          overwrite, allowPartialBoxes, expectedRevision: plan.revision,
          actorId: req.user!.id,
          actorName: req.user!.name,
        })
      } catch (error) {
        if (error instanceof DuplicateAllocationError) {
          return res.status(409).json({
            message:
              'Allocation already persisted for this plan. Recalculating requires explicit overwrite (persistOverwrite=1).',
          })
        }
        if (error instanceof AllocationPlanChangedError) {
          return res.status(409).json({ message: error.message })
        }
        throw error
      }
    }

    res.json(serializePlanningResult(
      { plan, previewFingerprint, dailyAllocations, weeklySummary, configWarnings, readinessDetails },
      readinessBlockers,
      responseReadinessDetails,
      persisted,
    ))
  } catch (error) {
    next(error)
  }
})

const scheduleSchema = z.object({
  expectedRevision: z.number().int().positive(),
  previewFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  releaseReason: z.string().trim().min(5).max(200),
  releaseKey: z.string().trim().min(1).max(120),
  approvalReason: z.string().trim().min(10).max(500).optional(),
  allowPartialBoxes: z.boolean().optional(),
})

router.post('/:id/schedule', requireRole('admin'), requireStage4Operations, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = scheduleSchema.parse(req.body)
    const result = await scheduleWeeklyPlanToQueue(
      String(req.params.id),
      req.user!.id,
      req.user!.name,
      body,
    )
    if (result.createdQueueItems > 0) {
      await publishWeeklyPlanQueueEvents(String(req.params.id), 'created')
    }
    res.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof Stage4ReleaseReadinessError) {
      return sendStage4NotReady(res, error.blockers)
    }
    if (error instanceof WeeklyPlanRevisionConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_REVISION_CONFLICT',
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanPreviewStaleError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_PREVIEW_STALE',
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanScheduleReplayConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_REPLAY_CONFLICT',
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanScheduleReconciliationError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_RECONCILIATION_REQUIRED',
        message: error.message,
      })
    }
    if (error instanceof WeeklyPlanScheduleConflictError) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_CONFLICT',
        message: error.message,
      })
    }
    if (error instanceof Error && error.message.includes('Only Robot G Assy plans can be scheduled')) {
      return res.status(409).json({
        code: 'WEEKLY_PLAN_SCHEDULE_SCOPE_INVALID',
        message: error.message,
      })
    }
    if (error instanceof Error && error.message.includes('Only draft plans can be scheduled')) {
      return res.status(409).json({ message: error.message })
    }
    next(error)
  }
})

const cancelItemsSchema = z.object({
  targetShift: z.union([z.literal(1), z.literal(2)]),
  queueItemIds: z.array(z.string().trim().min(1)).max(500).optional()
    .refine((ids) => !ids || new Set(ids).size === ids.length, {
      message: 'queueItemIds tidak boleh duplikat.',
    }),
  reason: z.string().trim().max(500).optional(),
})

router.post('/:id/cancel-items', requireRole('admin', 'leader'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = cancelItemsSchema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({
        message: 'Data pembatalan sebagian tidak valid.',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      })
    }
    const result = await cancelWeeklyPlanItems(
      String(req.params.id),
      parsed.data,
      { id: req.user!.id, name: req.user!.name },
    )
    if (result.kind === 'not-found') {
      return res.status(404).json({ message: 'Rencana produksi mingguan tidak ditemukan.' })
    }
    if (result.kind === 'invalid-status') {
      return res.status(400).json({ message: 'Hanya rencana draft atau approved yang dapat membatalkan antrean.' })
    }
    if (result.kind === 'blocked') {
      return res.status(409).json({
        message: 'Sebagian item antrean tidak dapat dibatalkan.',
        blockers: result.blockers,
      })
    }
    if (result.kind === 'no-candidates') {
      return res.status(409).json({
        message: 'Tidak ada item belum tercetak yang dapat dibatalkan pada shift ini.',
        preserved: result.preserved,
      })
    }
    if (result.response.cancelled.length > 0) {
      await publishWeeklyPlanQueueEvents(String(req.params.id), 'updated')
    }
    res.json(result.response)
  } catch (error) {
    if (error instanceof WeeklyPlanCancelItemsConflictError) {
      return res.status(409).json({ message: error.message })
    }
    next(error)
  }
})

router.post('/:id/cancel', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = weeklyPlanCancelSchema.parse(req.body)
    const result = await cancelWeeklyPlanWithQueue(
      String(req.params.id), { id: req.user!.id, name: req.user!.name }, body.reason,
    )
    if (result.kind === 'not-found') return res.status(404).json({ message: 'Weekly production plan not found.' })
    if (result.kind === 'invalid-status') return res.status(400).json({ message: 'Only draft or approved plans can be cancelled.' })
    if (result.kind === 'blocked') return res.status(409).json({ message: 'Antrean sudah diproses, dicetak, atau dipindai. Rencana tidak dapat dibatalkan.' })
    res.json(result.plan)
  } catch (error) {
    if (error instanceof WeeklyPlanQueueChangedError) {
      return res.status(409).json({ message: 'Antrean berubah saat dibatalkan. Muat ulang dan coba lagi.' })
    }
    next(error)
  }
})

router.delete('/:id', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await deleteWeeklyPlanWithQueue(String(req.params.id))
    if (result === 'not-found') return res.status(404).json({ message: 'Weekly production plan not found.' })
    if (result === 'not-eligible') return res.status(409).json({ message: 'Rencana ini tidak dapat dihapus.' })
    if (result === 'has-dependencies') {
      return res.status(409).json({ message: 'Rencana memiliki revisi terkait dan tidak dapat dihapus.' })
    }
    if (result === 'has-production-evidence') {
      return res.status(409).json({ message: 'Antrean sudah dicetak, dipindai, atau diproses. Rencana tidak dapat dihapus.' })
    }
    return res.status(204).end()
  } catch (error) {
    next(error)
  }
})

const approveSchema = z.object({
  reason: z.string().min(10).max(500).optional(),
})

router.post('/:id/approve', requireRole('admin'), requireStage4Operations, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = approveSchema.parse(req.body)
    const planId = String(req.params.id)

    const { plan, approvedOverload } = await approveWeeklyPlan(
      planId,
      req.user!.id,
      req.user!.name,
      body.reason
    )

    res.json({
      ok: true,
      plan: {
        id: plan.id,
        planNumber: plan.planNumber,
        status: plan.status,
        approvedByName: plan.approvedByName,
        approvedAt: plan.approvedAt?.toISOString(),
        approvalReason: plan.approvalReason,
        hasOverload: plan.hasOverload,
        approvedOverload,
      },
    })
  } catch (error) {
    if (error instanceof Error) {
      if (error.message.includes('Only draft plans can be approved')) {
        return res.status(400).json({ message: error.message })
      }
      if (error.message.includes('Approval reason required')) {
        return res.status(400).json({ message: error.message })
      }
      if (error.message.includes('Approval blocked')) {
        return res.status(400).json({ message: error.message })
      }
    }
    next(error)
  }
})

const releaseSchema = z.object({
  releaseReason: z.string().min(5).max(200),
  /// Stable idempotency key. Retries with the same key never create new QueueItems.
  releaseKey: z.string().min(1).max(120).optional(),
  /// Legacy alias kept for existing clients. Prefer releaseKey.
  queuePrefix: z.string().optional(),
})

router.post('/:id/release', requireRole('admin'), requireStage4Operations, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = releaseSchema.parse(req.body)
    const planId = String(req.params.id)
    const plan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: planId },
      include: { lines: { include: { part: true, days: { select: { releaseKey: true } } } } },
    })
    if (!plan) return res.status(404).json({ message: 'Weekly production plan not found.' })

    const activeLines = plan.lines.filter((line) => line.active)
    const isRobotGPilotLine = (line: typeof plan.lines[number]) =>
      line.line === 'Robot G' && line.part.type === 'Assy'
    const hasRobotGPilotLine = activeLines.some(isRobotGPilotLine)
    const allRobotGPilotLines = activeLines.length > 0 && activeLines.every(isRobotGPilotLine)
    const hasReleasedDays = activeLines.some((line) => line.days.some((day) => day.releaseKey !== null))
    const allDaysReleased = activeLines.length > 0 &&
      activeLines.every((line) => line.days.length > 0 && line.days.every((day) => day.releaseKey !== null))

    if (hasRobotGPilotLine && !allDaysReleased) {
      if (allRobotGPilotLines && plan.status === 'draft' && !hasReleasedDays) {
        return res.status(409).json({
          code: 'WEEKLY_PLAN_USE_SCHEDULE',
          message: 'Robot G Assy drafts must use /schedule for an atomic release.',
        })
      }
      return res.status(409).json({
        code: 'WEEKLY_PLAN_RECONCILIATION_REQUIRED',
        message: 'This Robot G plan needs reconciliation before any release.',
      })
    }

    const { warnings, calendar } = await getStage4PlanningConfig()
    if (warnings.length > 0) {
      return sendStage4NotReady(res, warnings)
    }

    const result = await releasePlanToQueue(
      planId,
      req.user!.id,
      req.user!.name,
      body.releaseReason,
      body.releaseKey ?? body.queuePrefix,
      calendar,
    )
    if (result.createdQueueItems > 0) {
      await publishWeeklyPlanQueueEvents(planId, 'created')
    }

    res.json({
      ok: true,
      ...result,
    })
  } catch (error) {
    if (error instanceof Stage4ReleaseReadinessError) {
      return sendStage4NotReady(res, error.blockers)
    }
    if (error instanceof Error) {
      if (error.message.includes('Plan must be approved before release')) {
        return res.status(403).json({ message: error.message })
      }
      if (error.message.includes('already released')) {
        return res.status(409).json({ message: error.message })
      }
    }
    next(error)
  }
})

export default router
