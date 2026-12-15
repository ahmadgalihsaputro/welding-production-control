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
  DEFAULT_SHIFT_CAPACITY,
  type DailyAllocation,
  type PartShiftAllocation,
  type PlanningLineInput,
} from '../lib/productionPlanningCore.js'
import { loadProductionCalendar } from '../lib/productionCalendar.js'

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
 * Get active shift configuration from ShiftConfig table.
 * Returns active shifts and computes capacity from workHours, maxOvertimeMinutes, operatorCount.
 */
async function getActiveShift(): Promise<{
  activeShift: ActiveShiftConfig
  shiftCapacity: { s1: ShiftCapacity; s2: ShiftCapacity }
  warnings: string[]
}> {
  const shifts = await prisma.shiftConfig.findMany({
    where: { active: true },
    orderBy: { start: 'asc' },
  })

  const s1 = shifts.find((s) => s.name === 'S1')
  const s2 = shifts.find((s) => s.name === 'S2')

  const activeShift: ActiveShiftConfig = {
    s1Active: !!s1,
    s2Active: !!s2,
  }

  const warnings: string[] = []

  // Compute capacity from DB config, fallback to defaults
  const computeCapacity = (shift: typeof s1 | undefined, defaultCap: ShiftCapacity): ShiftCapacity => {
    if (!shift) return defaultCap
    const workHours = shift.workHours ?? 0
    const operatorCount = shift.operatorCount ?? 1
    const maxOvertime = shift.maxOvertimeMinutes ?? 0
    const normal = Math.round(workHours * 60 * operatorCount)
    const overtime = Math.round(maxOvertime * operatorCount)
    return {
      normal: normal > 0 ? normal : defaultCap.normal,
      overtime: overtime >= 0 ? overtime : defaultCap.overtime,
      max: (normal > 0 ? normal : defaultCap.normal) + (overtime >= 0 ? overtime : defaultCap.overtime),
    }
  }

  const shiftCapacity = {
    s1: computeCapacity(s1, DEFAULT_SHIFT_CAPACITY.s1),
    s2: computeCapacity(s2, DEFAULT_SHIFT_CAPACITY.s2),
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
    warnings.push('NO_ACTIVE_SHIFT: neither S1 nor S2 is active in ShiftConfig')
  }

  return { activeShift, shiftCapacity, warnings }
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
): Promise<PlanningResult> {
  // Load plan with all lines and days
  const plan = await prisma.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: {
      lines: {
        include: {
          days: true,
          part: { select: { partNumber: true, cycleTime: true } },
        },
      },
    },
  })

  if (plan.status !== 'draft') {
    throw new Error('Only draft plans can be calculated.')
  }

  // Load shift configuration from DB
  const { activeShift, shiftCapacity, warnings: configWarnings } = await getActiveShift()

  // Load production calendar from AppSetting
  const calendar = await loadProductionCalendar()
  const calendarWarnings = calendar.source === 'default'
    ? ['CALENDAR_SOURCE: using default calendar (Mon-Sat, no holidays). Configure production-calendar AppSetting for actual calendar.']
    : []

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

  const { dailyAllocations, weeklySummary } = computePlanAllocations(planningLines, {
    activeShift,
    shiftCapacity,
    workdays: calendar.workdays,
    holidays: calendar.holidays,
    workingOverrides: calendar.workingOverrides,
  })

  // Prepend config warnings to all daily allocations
  if (configWarnings.length > 0 || calendarWarnings.length > 0) {
    const allWarnings = [...configWarnings, ...calendarWarnings]
    for (const alloc of dailyAllocations) {
      alloc.warnings = [...allWarnings, ...alloc.warnings]
    }
  }

  return { plan, dailyAllocations, weeklySummary }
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
