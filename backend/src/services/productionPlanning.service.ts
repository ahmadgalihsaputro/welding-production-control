/**
 * Production Planning Engine — Stage 4
 * 
 * Calculates daily production allocation based on weekly plan demand and shift capacity.
 * Uses business rule capacity values (not DB stored values which may be incorrect).
 * 
 * Implements Stage 1 Revisi 3:
 * - Section 8: Kanban full + partial
 * - Section 10: Load leveling, multi-part aggregation, backlog
 * - Section 11: Shift balancing (normal/overtime/overload)
 * - Section 12: Discrete kanban allocation, subset-sum DP, overload DP, tie-break
 * - Section 13: Spare capacity definitions
 */

import { PrismaClient, type Prisma } from '@prisma/client'
import type { ActiveShiftConfig } from '../lib/kanbanAllocation.js'
import {
  SHIFT_CAPACITY_S1,
  SHIFT_CAPACITY_S2,
  calculateShiftBalance,
  calculateSpares,
  computePlanAllocations,
  resolveCapMinutes,
  ShiftCapacity,
  type DailyAllocation,
  type PartShiftAllocation,
  type PlanningLineInput,
} from '../lib/productionPlanningCore.js'
import { isWorkingDate, loadProductionCalendar, type ProductionCalendar } from '../lib/productionCalendar.js'
import { allocateQueueNo } from '../lib/queue.js'

export {
  SHIFT_CAPACITY_S1,
  SHIFT_CAPACITY_S2,
  calculateShiftBalance,
  calculateSpares,
  resolveCapMinutes,
  type DailyAllocation,
  type PartShiftAllocation,
} from '../lib/productionPlanningCore.js'

const prisma = new PrismaClient()

/**
 * Result from planning calculation - includes the plan with lines.
 */
export interface PlanningResult {
  plan: Prisma.WeeklyProductionPlanGetPayload<{
    include: {
      lines: {
        include: {
          days: true
          part: { select: { partNumber: true; cycleTime: true } }
        }
      }
    }
  }>
  dailyAllocations: DailyAllocation[]
  configWarnings: string[]
  weeklySummary: {
    totalMinutes: number
    totalBacklogMinutes: number
    totalBacklogPcs: number
    daysWithOverload: number
    daysWithMasterDataMissing: number
    daysWithForcedOvertime: number
  }
}

/**
 * Canonical shift-name aliases. WPC data uses both "S1"/"S2" and the
 * historical "Shift 1"/"Shift 2" labels; both mean the same shift.
 */
const SHIFT_NAME_ALIASES: Record<'S1' | 'S2', string[]> = {
  S1: ['s1', 'shift 1', 'shift1'],
  S2: ['s2', 'shift 2', 'shift2'],
}

function isShiftNamed(name: string, aliases: string[]): boolean {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ')
  return aliases.includes(normalized)
}

/**
 * Get active shift configuration from ShiftConfig table.
 * Returns active shifts and computes capacity from workHours, maxOvertimeMinutes, operatorCount.
 * Ambiguous or incomplete config yields a readiness warning; never picks a row at random.
 */
async function getActiveShift() {
  const shifts = await prisma.shiftConfig.findMany({
    where: { active: true },
    orderBy: { start: 'asc' },
  })
  return evaluateShiftConfig(shifts)
}

export function evaluateShiftConfig(shifts: ReadonlyArray<{
  name: string
  workHours: number
  operatorCount: number
  maxOvertimeMinutes: number
}>): {
  activeShift: ActiveShiftConfig
  shiftCapacity: { s1: ShiftCapacity; s2: ShiftCapacity }
  warnings: string[]
} {
  const s1Matches = shifts.filter((s) => isShiftNamed(s.name, SHIFT_NAME_ALIASES.S1))
  const s2Matches = shifts.filter((s) => isShiftNamed(s.name, SHIFT_NAME_ALIASES.S2))
  const warnings: string[] = []

  if (s1Matches.length > 1) {
    warnings.push(
      `SHIFT_CONFIG_AMBIGUOUS: ${s1Matches.length} active ShiftConfig rows match S1 (` +
      `${s1Matches.map((s) => s.name).join(', ')}). Readiness blocked until duplicates are removed.`
    )
  }
  if (s2Matches.length > 1) {
    warnings.push(
      `SHIFT_CONFIG_AMBIGUOUS: ${s2Matches.length} active ShiftConfig rows match S2 (` +
      `${s2Matches.map((s) => s.name).join(', ')}). Readiness blocked until duplicates are removed.`
    )
  }

  const s1 = s1Matches.length === 1 ? s1Matches[0] : undefined
  const s2 = s2Matches.length === 1 ? s2Matches[0] : undefined

  const computeCapacity = (label: string, shift: typeof s1): ShiftCapacity => {
    if (!shift) return { normal: 0, overtime: 0, max: 0 }
    const { workHours, operatorCount, maxOvertimeMinutes } = shift
    const normal = Math.round(workHours * 60 * operatorCount)
    const overtime = Math.round(maxOvertimeMinutes * operatorCount)
    if (!Number.isFinite(normal) || normal <= 0 || workHours <= 0 || operatorCount <= 0 ||
        !Number.isFinite(overtime) || maxOvertimeMinutes < 0) {
      warnings.push(
        `SHIFT_CONFIG_INCOMPLETE: ${label} "${shift.name}" has workHours=${workHours}, ` +
        `operatorCount=${operatorCount}, maxOvertimeMinutes=${maxOvertimeMinutes}. ` +
        'A positive capacity and non-negative overtime are required.'
      )
      return { normal: 0, overtime: 0, max: 0 }
    }
    return { normal, overtime, max: normal + overtime }
  }

  const shiftCapacity = {
    s1: computeCapacity('S1', s1),
    s2: computeCapacity('S2', s2),
  }
  const activeShift: ActiveShiftConfig = {
    s1Active: shiftCapacity.s1.max > 0,
    s2Active: shiftCapacity.s2.max > 0,
  }

  // S1 overtime mismatch detection (business rule: 200 min accepted, DB has 9 min)
  if (s1 && s1.maxOvertimeMinutes !== undefined && s1.maxOvertimeMinutes !== 200) {
    warnings.push(
      `SHIFT_CONFIG_MISMATCH: S1 maxOvertimeMinutes in DB is ${s1.maxOvertimeMinutes} min, ` +
      `but Q-02 accepted value is 200 min. This will cause capacity mismatch.`
    )
  }

  // Validate active shifts
  if (!activeShift.s1Active && !activeShift.s2Active) {
    warnings.push('NO_ACTIVE_SHIFT: neither S1 nor S2 has valid active capacity in ShiftConfig')
  }

  return { activeShift, shiftCapacity, warnings }
}

export async function getStage4PlanningConfig() {
  const [{ activeShift, shiftCapacity, warnings }, calendar] = await Promise.all([
    getActiveShift(),
    loadProductionCalendar(),
  ])
  if (calendar.source === 'default') {
    warnings.push('CALENDAR_SOURCE: using a preview-only fallback calendar. Configure production-calendar AppSetting.')
  }
  return { activeShift, shiftCapacity, calendar, warnings }
}

export function getStage4AllocationBlockers(
  dailyAllocations: readonly DailyAllocation[],
  configWarnings: readonly string[],
): string[] {
  return [...new Set([
    ...configWarnings,
    ...dailyAllocations.flatMap((allocation) => [
      ...allocation.masterDataIssues,
      ...allocation.warnings.filter((warning) => warning.startsWith('NON_WORKING_DAY:')),
    ]),
    ...(dailyAllocations.length === 0 ? ['NO_DAILY_ALLOCATIONS'] : []),
  ])]
}

export class Stage4ReleaseReadinessError extends Error {
  constructor(public readonly blockers: string[]) {
    super('Stage 4 belum siap dirilis.')
  }
}

/**
 * Calculate production allocation for a weekly plan.
 * 
 * Implements Stage 1 §10.1a order:
 * 1. Hitung demand mingguan per part
 * 2. Konversi ke unit kanban utuh + parsial per part
 * 3. Bagi unit per part ke tanggal feasible
 * 4. Hitung M(date) = jumlah menit seluruh part pada tanggal itu
 * 5. Tentukan shift aktif pada tanggal itu
 * 6. Kapasitas tanggal = kapasitas shift aktif; hari non-working = 0
 * 7. Alokasikan unit ke shift; hitung overload/backlog per tanggal
 * 8. Jumlahkan hasil harian menjadi laporan mingguan
 */
export async function calculatePlanProduction(
  planId: string,
  userId: string,
  options: { allowPartialBoxes?: boolean } = {},
): Promise<PlanningResult> {
  // Load plan with all lines and days
  const plan = await prisma.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: {
      lines: {
        include: {
          days: true,
          part: { select: { partNumber: true, cycleTime: true, packaging: true } },
        },
      },
    },
  })

  if (plan.status !== 'draft') {
    throw new Error('Only draft plans can be calculated.')
  }

  const { activeShift, shiftCapacity, calendar, warnings: configWarnings } = await getStage4PlanningConfig()

  const planningLines: PlanningLineInput[] = plan.lines.map((line) => ({
    id: line.id,
    partNumber: line.partNumber,
    customerCollectQty: line.customerCollectQty,
    qtyPerKanban: line.part.packaging,
    cycleTimeSeconds: line.part.cycleTime ?? null,
    days: line.days.map((day) => ({
      id: day.id,
      lineId: day.lineId,
      collectDate: day.collectDate.toISOString().slice(0, 10),
      customerCollectQty: day.customerCollectQty,
    })),
  }))

  const { dailyAllocations, weeklySummary } = computePlanAllocations(planningLines, {
    activeShift,
    shiftCapacity,
    allowPartialBoxes: options.allowPartialBoxes ?? false,
    workdays: calendar.workdays,
    holidays: calendar.holidays,
    workingOverrides: calendar.workingOverrides,
  })

  // Prepend config warnings to all daily allocations
  if (configWarnings.length > 0) {
    for (const alloc of dailyAllocations) {
      const seenNoActiveShift = new Set<string>()
      alloc.warnings = [...configWarnings, ...alloc.warnings].filter((warning) => {
        if (!warning.startsWith('NO_ACTIVE_SHIFT:')) return true
        if (seenNoActiveShift.has('NO_ACTIVE_SHIFT')) return false
        seenNoActiveShift.add('NO_ACTIVE_SHIFT')
        return true
      })
    }
  }

  return { plan, dailyAllocations, weeklySummary, configWarnings }
}

/**
 * Pure mapping from a daily allocation + its line entry to the
 * WeeklyProductionPlanDay update payload (Stage 1 §12-§13).
 */
export function buildDayAllocationUpdate(
  alloc: DailyAllocation,
  line: DailyAllocation['lines'][number]
): Prisma.WeeklyProductionPlanDayUpdateInput {
  const s1 = alloc.s1Allocation
  const s2 = alloc.s2Allocation
  // Null when both shifts are used or none: a single targetShift cannot
  // represent a dual-shift day.
  const targetShift = s1 && !s2 ? 1 : s2 && !s1 ? 2 : null
  return {
    productionDate: new Date(`${alloc.productionDate}T00:00:00.000Z`),
    targetShift,
    plannedQtyPcs: line.plannedQtyPcs,
    allocationStatus: alloc.allocationStatus,
    s1NormalMinutes: s1 ? Math.round(s1.normalMinutes) : null,
    s1OvertimeMinutes: s1 ? Math.round(s1.overtimeMinutes) : null,
    s1NormalSpareMinutes: s1 ? Math.round(s1.normalSpareMinutes) : null,
    s1OvertimeSpareMinutes: s1 ? Math.round(s1.overtimeSpareMinutes) : null,
    s1TotalSpareMinutes: s1 ? Math.round(s1.totalSpareMinutes) : null,
    s2NormalMinutes: s2 ? Math.round(s2.normalMinutes) : null,
    s2OvertimeMinutes: s2 ? Math.round(s2.overtimeMinutes) : null,
    s2NormalSpareMinutes: s2 ? Math.round(s2.normalSpareMinutes) : null,
    s2OvertimeSpareMinutes: s2 ? Math.round(s2.overtimeSpareMinutes) : null,
    s2TotalSpareMinutes: s2 ? Math.round(s2.totalSpareMinutes) : null,
    overloadMinutes: Math.round(alloc.overloadMinutes),
    backlogPcs: line.backlogPcs,
  }
}

/** Thrown when persisting would overwrite an existing allocation. */
export class DuplicateAllocationError extends Error {
  constructor(public readonly dayIds: string[]) {
    super('Allocation already persisted for this plan. Pass overwrite to recalculate.')
    this.name = 'DuplicateAllocationError'
  }
}

/**
 * Approve a weekly production plan.
 * 
 * Rules:
 * - Plan must be in 'draft' status
 * - If hasOverload = true, approvalReason is REQUIRED (min 10 chars)
 * - If hasOverload = false, approvalReason is OPTIONAL
 * - Cannot approve if cycle time missing, shift config mismatch, calendar default, or no active shift
 * - Sets approvedOverload = hasOverload (true when overload was approved)
 */
export async function approveWeeklyPlan(
  planId: string,
  userId: string,
  userName: string,
  reason: string | undefined
): Promise<{
  plan: Prisma.WeeklyProductionPlanGetPayload<{
    include: { lines: { include: { days: true } } }
  }>
  approvedOverload: boolean
}> {
  return prisma.$transaction(async (tx) => {
    const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
      where: { id: planId },
      include: { lines: { include: { days: true, part: true } } },
    })

    if (plan.status !== 'draft') {
      throw new Error('Only draft plans can be approved.')
    }

    // Check for approval blockers by recalculating
    const { activeShift, shiftCapacity, calendar, warnings: configWarnings } = await getStage4PlanningConfig()

    const planningLines: PlanningLineInput[] = plan.lines.map((line) => ({
      id: line.id,
      partNumber: line.partNumber,
      customerCollectQty: line.customerCollectQty,
      qtyPerKanban: line.qtyPerKanban,
      cycleTimeSeconds: line.part.cycleTime ?? null,
      days: line.days.map((day) => ({
        id: day.id,
        lineId: day.lineId,
        collectDate: day.collectDate.toISOString().slice(0, 10),
        customerCollectQty: day.customerCollectQty,
      })),
    }))

    const { dailyAllocations } = computePlanAllocations(planningLines, {
      activeShift,
      shiftCapacity,
      workdays: calendar.workdays,
      holidays: calendar.holidays,
      workingOverrides: calendar.workingOverrides,
    })

    const blockers = getStage4AllocationBlockers(dailyAllocations, configWarnings)
    if (blockers.length > 0) {
      throw new Error(`Approval blocked: ${blockers.join(', ')}.`)
    }

    // Validate reason for overload
    const hasOverload = dailyAllocations.some((a) => a.allocationStatus === 'OVERLOAD')
    if (hasOverload && (!reason || reason.trim().length < 10)) {
      throw new Error('Approval reason required for overload plans (minimum 10 characters).')
    }

    const approvedOverload = hasOverload

    const updated = await tx.weeklyProductionPlan.update({
      where: { id: planId },
      data: {
        status: 'approved',
        approvedById: userId,
        approvedByName: userName,
        approvedAt: new Date(),
        approvalReason: reason?.trim() || null,
        approvedOverload,
      },
      include: { lines: { include: { days: true } } },
    })

    // Audit log
    await tx.auditLog.create({
      data: {
        title: 'Weekly Production Plan approved',
        detail: `${updated.planNumber} · ${userName} · ${hasOverload ? 'Overload approved for release' : 'Normal plan approved'}`,
        type: 'plan',
        line: updated.planNumber,
      },
    })

    return { plan: updated, approvedOverload }
  })
}

/**
 * Release approved plan to QueueItems.
 * 
 * Rules:
 * - Plan must be 'approved'
 * - If hasOverload and approvedOverload = true, only days with allocationStatus !== 'OVERLOAD' can release
 * - Release quantity = plannedQtyPcs (backlog is stored separately per PQ-01 Opsi C)
 * - Backlog preserved (NOT added to queue)
 * - One QueueItem per kanban unit (per A-04)
 * - Idempotent via releaseKey batch ID
 */
export async function releasePlanToQueue(
  planId: string,
  userId: string,
  userName: string,
  releaseReason: string,
  requestedKey?: string,
  productionCalendar?: ProductionCalendar,
): Promise<{
  releasedDays: number
  createdQueueItems: number
  releaseBatch: string
  details: Array<{
    dayId: string
    partNumber: string
    collectDate: string
    productionDate: string
    plannedQtyPcs: number
    backlogPcs: number
    releasedQty: number
    status: 'success' | 'no-release-needed' | 'blocked-overload'
  }>
}> {
  const calendar = productionCalendar ?? await loadProductionCalendar()
  return prisma.$transaction(async (tx) => {
    // Serialise releases per plan: without this lock two concurrent requests can
    // both read releaseKey = null and create duplicate QueueItems.
    await tx.$queryRaw`SELECT id FROM "WeeklyProductionPlan" WHERE id = ${planId} FOR UPDATE`

    const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
      where: { id: planId },
      include: {
        lines: {
          include: {
            days: true,
            part: { select: { partNumber: true, line: true, type: true, packaging: true, cycleTime: true } },
          },
        },
      },
    })

    if (plan.status !== 'approved') {
      throw new Error('Plan must be approved before release.')
    }

    const blockers = new Set<string>()
    for (const line of plan.lines) {
      if (!line.part.cycleTime || line.part.cycleTime <= 0) {
        blockers.add(`CYCLE_TIME_MISSING:${line.partNumber}`)
      }
      for (const day of line.days) {
        if ((day.plannedQtyPcs ?? 0) <= 0) continue
        const date = (day.productionDate ?? day.collectDate).toISOString().slice(0, 10)
        if (!isWorkingDate(date, calendar)) blockers.add(`NON_WORKING_DAY:${date}`)
      }
    }
    if (blockers.size > 0) throw new Stage4ReleaseReadinessError([...blockers])

    // One request = one idempotency key. Each day stores `<key>:<dayId>` so the
    // global unique constraint on releaseKey holds for multi-day plans.
    const releaseBatch = requestedKey?.trim() || `REL-${Date.now()}`
    const keyPrefix = `${releaseBatch}:`

    const existingDays = await tx.weeklyProductionPlanDay.findMany({
      where: { line: { planId }, releaseKey: { startsWith: keyPrefix } },
      include: { line: { select: { partNumber: true } } },
      orderBy: [{ collectDate: 'asc' }, { lineId: 'asc' }],
    })
    if (existingDays.length > 0) {
      // Replay of the same request key: idempotent, no new QueueItems.
      return {
        releasedDays: existingDays.length,
        createdQueueItems: 0,
        releaseBatch,
        details: existingDays.map((d) => ({
          dayId: d.id,
          partNumber: d.line.partNumber,
          collectDate: d.collectDate.toISOString().slice(0, 10),
          productionDate: d.productionDate?.toISOString().slice(0, 10) ?? d.collectDate.toISOString().slice(0, 10),
          plannedQtyPcs: d.plannedQtyPcs ?? 0,
          backlogPcs: d.backlogPcs ?? 0,
          releasedQty: 0,
          status: 'success' as const,
        })),
      }
    }

    const alreadyReleased = await tx.weeklyProductionPlanDay.findFirst({
      where: { line: { planId }, releaseKey: { not: null } },
    })
    if (alreadyReleased) {
      throw new Error(
        'Plan already released under a different releaseKey. A-09 reconciliation is required before re-release.'
      )
    }

    // Get days to release. Part fields live on ProductionPart, not on the line.
    const days = await tx.weeklyProductionPlanDay.findMany({
      where: { line: { planId }, releaseKey: null },
      include: {
        line: {
          select: {
            partNumber: true,
            line: true,
            model: true,
            part: { select: { type: true, process: true, packaging: true, cycleTime: true } },
          },
        },
      },
      orderBy: [{ collectDate: 'asc' }, { lineId: 'asc' }],
    })

    if (days.length === 0) {
      return { releasedDays: 0, createdQueueItems: 0, releaseBatch, details: [] }
    }

    const hasOverload = plan.hasOverload
    const approvedOverload = plan.approvedOverload === true

    let createdQueueItems = 0
    const details: Array<{
      dayId: string
      partNumber: string
      collectDate: string
      productionDate: string
      plannedQtyPcs: number
      backlogPcs: number
      releasedQty: number
      status: 'success' | 'no-release-needed' | 'blocked-overload'
    }> = []

    for (const day of days) {
      const plannedQty = day.plannedQtyPcs ?? 0
      const backlog = day.backlogPcs ?? 0
      const releaseQty = plannedQty
      const productionDate = day.productionDate?.toISOString().slice(0, 10) ?? day.collectDate.toISOString().slice(0, 10)
      const targetShift = day.targetShift ?? 1

      // Check if overload day and overload not approved
      const isOverloadDay = day.allocationStatus === 'OVERLOAD'
      if (isOverloadDay && hasOverload && !approvedOverload) {
        details.push({
          dayId: day.id,
          partNumber: day.line.partNumber,
          collectDate: day.collectDate.toISOString().slice(0, 10),
          productionDate,
          plannedQtyPcs: plannedQty,
          backlogPcs: backlog,
          releasedQty: 0,
          status: 'blocked-overload',
        })
        continue
      }

      if (releaseQty === 0) {
        // No items to release, but mark day as released
        await tx.weeklyProductionPlanDay.update({
          where: { id: day.id },
          data: { releaseKey: `${releaseBatch}:${day.id}`, releasedAt: new Date() },
        })
        details.push({
          dayId: day.id,
          partNumber: day.line.partNumber,
          collectDate: day.collectDate.toISOString().slice(0, 10),
          productionDate,
          plannedQtyPcs: plannedQty,
          backlogPcs: backlog,
          releasedQty: 0,
          status: 'no-release-needed',
        })
        continue
      }

      // Create QueueItems - one per kanban unit (per A-04)
      // Calculate number of kanbans = ceil(releaseQty / qtyPerKanban)
      const qtyPerKanban = day.line.part.packaging ?? 1
      const numKanbans = Math.ceil(releaseQty / qtyPerKanban)

      for (let i = 0; i < numKanbans; i++) {
        const kanbanQty = Math.min(qtyPerKanban, releaseQty - i * qtyPerKanban)
        const queueNo = await allocateQueueNo(tx)

        // Generate kanban code
        const kanbanCode = `${day.line.partNumber}-${day.line.part.type}-${productionDate}-S${targetShift}-${queueNo.toString().padStart(4, '0')}`

        await tx.queueItem.create({
          data: {
            no: queueNo,
            partNumber: day.line.partNumber,
            model: day.line.model,
            type: day.line.part.type === 'Assy' ? 'Assy' : 'Sub_Assy',
            line: day.line.line,
            process: day.line.part.process,
            targetShift,
            kanban: kanbanCode,
            taken: kanbanQty,
            status: 'waiting',
            priority: 'normal',
            collectDate: new Date(`${productionDate}T00:00:00.000Z`),
            planStatus: 'planned',
            time: new Date().toTimeString().slice(0, 5),
          },
        })
        createdQueueItems++
      }

      await tx.weeklyProductionPlanDay.update({
        where: { id: day.id },
        data: { releaseKey: `${releaseBatch}:${day.id}`, releasedAt: new Date() },
      })

      details.push({
        dayId: day.id,
        partNumber: day.line.partNumber,
        collectDate: day.collectDate.toISOString().slice(0, 10),
        productionDate,
        plannedQtyPcs: plannedQty,
        backlogPcs: backlog,
        releasedQty: releaseQty,
        status: 'success',
      })
    }

    // Audit log
    await tx.auditLog.create({
      data: {
        title: 'Production items released from weekly plan',
        detail: `${plan.planNumber} · Batch ${releaseBatch} · ${createdQueueItems} items released`,
        type: 'plan',
        line: plan.planNumber,
      },
    })

    return {
      releasedDays: details.filter((d) => d.status === 'success').length,
      createdQueueItems,
      releaseBatch,
      details,
    }
  })
}

/**
 * Persist production allocation results to the database.
 *
 * Runs in a single transaction: either every day row of the plan is updated
 * (plus the plan-level hasOverload flag) or nothing is. Never creates
 * QueueItem, stock movements or ledger entries.
 *
 * Duplicate protection: if any target day already has an allocationStatus,
 * the call fails unless options.overwrite is explicitly true.
 */
export async function persistProductionAllocation(
  planId: string,
  allocations: DailyAllocation[],
  options: { overwrite?: boolean } = {}
): Promise<{ daysUpdated: number; hasOverload: boolean }> {
  const hasOverload = allocations.some((a) => a.allocationStatus === 'OVERLOAD')

  return prisma.$transaction(async (tx) => {
    const days = await tx.weeklyProductionPlanDay.findMany({
      where: { line: { planId } },
      select: { id: true, lineId: true, collectDate: true, allocationStatus: true },
    })

    if (!options.overwrite) {
      const alreadyAllocated = days.filter((d) => d.allocationStatus !== null)
      if (alreadyAllocated.length > 0) {
        throw new DuplicateAllocationError(alreadyAllocated.map((d) => d.id))
      }
    }

    const dayByKey = new Map(
      days.map((d) => [`${d.lineId}|${d.collectDate.toISOString().slice(0, 10)}`, d])
    )

    let daysUpdated = 0
    for (const alloc of allocations) {
      for (const line of alloc.lines) {
        const day = dayByKey.get(`${line.lineId}|${alloc.collectDate}`)
        if (!day) {
          throw new Error(
            `Day row not found for line ${line.lineId} on ${alloc.collectDate}.`
          )
        }
        await tx.weeklyProductionPlanDay.update({
          where: { id: day.id },
          data: buildDayAllocationUpdate(alloc, line),
        })
        daysUpdated++
      }
    }

    await tx.weeklyProductionPlan.update({
      where: { id: planId },
      data: { hasOverload },
    })

    return { daysUpdated, hasOverload }
  })
}
