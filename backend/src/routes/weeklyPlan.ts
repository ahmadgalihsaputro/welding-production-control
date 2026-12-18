import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma.js'
import { weeklyPlanListWhere } from '../lib/weeklyPlanList.js'
import { authenticate, type AuthenticatedRequest, requireRole } from '../middleware/auth.js'
import {
  guardStage4Calculation,
  requestsStage4Overwrite,
  requestsStage4Persistence,
  requireStage4Operations,
  sendStage4NotReady,
  stage4ReadinessBlockers,
} from '../middleware/stage4Operations.js'
import {
  collectDatesInPeriod,
  distributeDays,
  hasPersistedAllocationData,
  lineMasterDataStatus,
  isEligibleWeeklyPlanPart,
  mapDailyCollectQuantities,
  weeklyPlanCreateSchema,
  weeklyPlanCancelSchema,
  type PlanCalendar,
  type WeeklyPlanCreateInput,
} from '../lib/weeklyPlan.js'
import {
  calculatePlanProduction,
  persistProductionAllocation,
  DuplicateAllocationError,
  type DailyAllocation,
  approveWeeklyPlan,
  releasePlanToQueue,
  getStage4PlanningConfig,
  getStage4AllocationBlockers,
  Stage4ReleaseReadinessError,
} from '../services/productionPlanning.service.js'
import { loadProductionCalendar } from '../lib/productionCalendar.js'

const router = Router()

router.use(authenticate)

async function getCalendar(): Promise<PlanCalendar> {
  const calendar = await loadProductionCalendar()
  return {
    workdays: calendar.workdays,
    holidays: calendar.holidays,
    workingOverrides: calendar.workingOverrides,
  }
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

router.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const page = Math.max(Number(req.query.page) || 1, 1)
    const take = Math.max(1, Math.min(Number(req.query.take) || 20, 100))
    const skip = (page - 1) * take

    if (status && !['active', 'draft', 'approved', 'released', 'cancelled'].includes(status)) {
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

    const planNumber = body.planNumber?.trim() || generatePlanNumber()
    const existing = await prisma.weeklyProductionPlan.findFirst({
      where: { planNumber, revision: 1 } satisfies Prisma.WeeklyProductionPlanWhereInput,
    })
    if (existing) {
      return res.status(409).json({ message: 'Plan number already exists. Provide a custom one or retry.' })
    }

    const result = await prisma.$transaction(async (tx) => {
      const plan = await tx.weeklyProductionPlan.create({
        data: {
          planNumber,
          revision: 1,
          periodStart: new Date(`${body.periodStart}T00:00:00.000Z`),
          periodEnd: new Date(`${body.periodEnd}T00:00:00.000Z`),
          workingDays: dates.length,
          status: 'draft',
          notes: body.notes ?? null,
          createdById: req.user!.id,
          createdByName: req.user!.name,
        },
      })

      for (const line of body.lines) {
        const part = partMap.get(line.partNumber)!
        const qtyPerKanban = part.packaging ?? 1
        const masterData = lineMasterDataStatus(part.cycleTime)

        const { customerCollectQty, distributedDays } = getLineDemand(line, dates, qtyPerKanban)
        const totalKanban = distributedDays.reduce((sum, day) => sum + day.plannedKanban, 0)
        const remainderPcs = distributedDays.reduce((sum, day) => sum + day.partialPcs, 0)

        const createdLine = await tx.weeklyProductionPlanLine.create({
          data: {
            planId: plan.id,
            partNumber: part.partNumber,
            model: part.models[0] ?? '',
            line: part.line,
            customerCollectQty,
            qtyPerKanban,
            qtyPerKanbanSource: part.packaging ? 'packaging' : 'default',
            kanbanRequired: totalKanban,
            remainderPcs,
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

      return tx.weeklyProductionPlan.findUnique({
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
    })

    res.status(201).json(result)
  } catch (error) {
    next(error)
  }
})

router.patch('/:id', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = weeklyPlanCreateSchema.parse(req.body) as WeeklyPlanCreateInput
    const calendar = await getCalendar()

    const dates = collectDatesInPeriod(calendar, body.periodStart, body.periodEnd)
    if (dates.length === 0) {
      return res.status(400).json({ message: 'No working days in the selected period.' })
    }

    const existingPlan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: String(req.params.id) },
      include: { lines: { include: { days: true } } },
    })
    if (!existingPlan) return res.status(404).json({ message: 'Weekly production plan not found.' })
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
      await tx.weeklyProductionPlanDay.deleteMany({
        where: { line: { planId: existingPlan.id } },
      })
      await tx.weeklyProductionPlanLine.deleteMany({ where: { planId: existingPlan.id } })

      for (const line of body.lines) {
        const part = partMap.get(line.partNumber)!
        const legacySavedLine = existingPlan.lines.find((savedLine) =>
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

      return tx.weeklyProductionPlan.findUnique({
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
    })

    res.json(result)
  } catch (error) {
    next(error)
  }
})

router.post('/:id/calculate', requireRole('admin'), guardStage4Calculation, async (req: AuthenticatedRequest, res, next) => {
  try {
    const planId = String(req.params.id)
    const persist = requestsStage4Persistence(req.query)
    const allowPartialBoxes = req.query.allowPartialBoxes === '1'

    const { plan, dailyAllocations, weeklySummary, configWarnings } = await calculatePlanProduction(
      planId,
      req.user!.id,
      { allowPartialBoxes },
    )

    // Persistence is explicit opt-in; duplicate protection rejects a silent
    // overwrite of an existing allocation (409).
    const overwrite = requestsStage4Overwrite(req.query)
    const readinessBlockers = stage4ReadinessBlockers([
      ...getStage4AllocationBlockers(dailyAllocations, configWarnings),
      ...(process.env.STAGE4_OPERATIONS_ENABLED === 'true'
        ? []
        : ['STAGE4_OPERATIONS_DISABLED: Operasi Stage 4 belum diaktifkan.']),
    ])
    let persisted: { daysUpdated: number; hasOverload: boolean } | null = null
    if (persist) {
      if (readinessBlockers.length > 0) {
        return sendStage4NotReady(res, readinessBlockers)
      }
      try {
        persisted = await persistProductionAllocation(planId, dailyAllocations, { overwrite })
      } catch (error) {
        if (error instanceof DuplicateAllocationError) {
          return res.status(409).json({
            message:
              'Allocation already persisted for this plan. Recalculating requires explicit overwrite (persistOverwrite=1).',
          })
        }
        throw error
      }
    }

    res.json({
      operationalReady: readinessBlockers.length === 0,
      readinessBlockers,
      persistResult: persisted,
      plan: {
        id: plan.id,
        planNumber: plan.planNumber,
        status: plan.status,
        hasOverload: (plan as { hasOverload?: boolean }).hasOverload ?? false,
        lines: plan.lines.map(line => ({
          id: line.id,
          partNumber: line.partNumber,
          model: line.model,
          line: line.line,
          customerCollectQty: line.customerCollectQty,
          cycleTimeSeconds: line.part.cycleTime ?? null,
          masterDataStatus: lineMasterDataStatus(line.part.cycleTime).status,
          days: line.days.map(d => ({
            id: d.id,
            collectDate: d.collectDate.toISOString().slice(0, 10),
            customerCollectQty: d.customerCollectQty,
          })),
        })),
      },
      weeklySummary,
      dailyAllocations: dailyAllocations.map(alloc => {
        const targetShift = alloc.s1Allocation ? 1 : alloc.s2Allocation ? 2 : null
        const normalMinutes = alloc.s1Allocation
          ? alloc.s1Allocation.normalMinutes
          : alloc.s2Allocation
            ? alloc.s2Allocation.normalMinutes
            : 0
        const overtimeMinutes = alloc.s1Allocation
          ? alloc.s1Allocation.overtimeMinutes
          : alloc.s2Allocation
            ? alloc.s2Allocation.overtimeMinutes
            : 0
        return {
          collectDate: alloc.collectDate,
          productionDate: alloc.productionDate,
          totalMinutes: alloc.totalMinutes,
          overloadMinutes: alloc.overloadMinutes,
          allocationStatus: alloc.allocationStatus,
          warnings: alloc.warnings,
          masterDataIssues: alloc.masterDataIssues,
          targetShift,
          normalMinutes,
          overtimeMinutes,
          normalSpareMinutes: alloc.s1Allocation
            ? alloc.s1Allocation.normalSpareMinutes
            : alloc.s2Allocation
              ? alloc.s2Allocation.normalSpareMinutes
              : 0,
          overtimeSpareMinutes: alloc.s1Allocation
            ? alloc.s1Allocation.overtimeSpareMinutes
            : alloc.s2Allocation
              ? alloc.s2Allocation.overtimeSpareMinutes
              : 0,
          totalSpareMinutes: alloc.s1Allocation
            ? alloc.s1Allocation.totalSpareMinutes
            : alloc.s2Allocation
              ? alloc.s2Allocation.totalSpareMinutes
              : 0,
          s1Units: alloc.s1Units.map((u) => ({
            partNumber: u.partNumber,
            sequence: u.sequence,
            pcs: u.pcs,
            durationMinutes: u.durationMinutes,
            isPartial: u.isPartial,
          })),
          s2Units: alloc.s2Units.map((u) => ({
            partNumber: u.partNumber,
            sequence: u.sequence,
            pcs: u.pcs,
            durationMinutes: u.durationMinutes,
            isPartial: u.isPartial,
          })),
          backlogUnits: alloc.backlogUnits.map((u) => ({
            partNumber: u.partNumber,
            sequence: u.sequence,
            pcs: u.pcs,
            durationMinutes: u.durationMinutes,
            isPartial: u.isPartial,
          })),
          partShiftAllocations: alloc.partShiftAllocations.map((psa) => ({
            partNumber: psa.partNumber,
            shift: psa.shift,
            totalPcs: psa.totalPcs,
            totalMinutes: psa.totalMinutes,
            normalMinutes: psa.normalMinutes,
            overtimeMinutes: psa.overtimeMinutes,
          })),
          lines: alloc.lines.map(l => ({
            lineId: l.lineId,
            partNumber: l.partNumber,
            plannedQtyPcs: l.plannedQtyPcs,
            totalMinutes: l.totalMinutes,
            cycleTimeSeconds: l.cycleTimeSeconds,
            masterDataStatus: l.masterDataStatus,
            s1Pcs: l.s1Pcs,
            s2Pcs: l.s2Pcs,
            backlogPcs: l.backlogPcs,
            qtyPerKanban: l.qtyPerKanban,
            fullKanbanCount: l.fullKanbanCount,
            partialKanbanCount: l.partialKanbanCount,
            packagingBacklogPcs: l.packagingBacklogPcs,
          })),
        }
      }),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/:id/cancel', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = weeklyPlanCancelSchema.parse(req.body)

    const existingPlan = await prisma.weeklyProductionPlan.findUnique({
      where: { id: String(req.params.id) },
    })
    if (!existingPlan) return res.status(404).json({ message: 'Weekly production plan not found.' })
    if (existingPlan.status !== 'draft') {
      return res.status(400).json({ message: 'Only draft plans can be cancelled.' })
    }

    const updated = await prisma.weeklyProductionPlan.update({
      where: { id: existingPlan.id },
      data: {
        status: 'cancelled',
        cancelReason: body.reason ?? null,
        cancelledAt: new Date(),
        cancelledByName: req.user!.name,
      },
    })

    res.json(updated)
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
