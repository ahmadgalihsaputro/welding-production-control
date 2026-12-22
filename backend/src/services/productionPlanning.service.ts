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

import { Prisma, PrismaClient } from '@prisma/client'
import { createHash } from 'node:crypto'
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
import { isWorkingDate, loadProductionCalendar, type ProductionCalendar } from '../shared/productionCalendar.js'
import { allocateQueueNo } from '../shared/queue.js'
import { appendWeeklyPlanHistoryEvent, editWeeklyPlanHistoryChanges } from '../lib/weeklyPlanHistory.js'
import { buildReleaseSnapshot, lockWeeklyPlan, readReleaseSnapshot } from '../lib/weeklyPlanReleaseSnapshot.js'
import {
  editCollectDates,
  distributeDays,
  isEligibleWeeklyPlanPart,
  lineMasterDataStatus,
  mapDailyCollectQuantities,
  type WeeklyPlanPatchInput,
} from '../lib/weeklyPlan.js'
import {
  reconcileWeeklyPlanQueue,
  type ScheduledQueueItem,
  type ScheduledQueueUnit,
  type WeeklyPlanQueueEditBlocker,
} from '../lib/weeklyPlanQueueReconciliation.js'

export {
  SHIFT_CAPACITY_S1,
  SHIFT_CAPACITY_S2,
  calculateShiftBalance,
  calculateSpares,
  resolveCapMinutes,
  type DailyAllocation,
  type PartShiftAllocation,
} from '../lib/productionPlanningCore.js'

export function dailyAllocationCapacitySummary(alloc: DailyAllocation) {
  const shifts = [alloc.s1Allocation, alloc.s2Allocation].filter((shift) => shift !== null)
  return {
    targetShift: shifts.filter((shift) => shift.totalMinutes > 0).length === 1
      ? shifts.find((shift) => shift.totalMinutes > 0)!.shift : null,
    normalMinutes: shifts.reduce((sum, shift) => sum + shift.normalMinutes, 0),
    overtimeMinutes: shifts.reduce((sum, shift) => sum + shift.overtimeMinutes, 0),
    normalSpareMinutes: shifts.reduce((sum, shift) => sum + shift.normalSpareMinutes, 0),
    overtimeSpareMinutes: shifts.reduce((sum, shift) => sum + shift.overtimeSpareMinutes, 0),
    totalSpareMinutes: shifts.reduce((sum, shift) => sum + shift.totalSpareMinutes, 0),
  }
}

const prisma = new PrismaClient()
type PlanningClient = PrismaClient | Prisma.TransactionClient

/**
 * Result from planning calculation - includes the plan with lines.
 */
export interface PlanningResult {
  plan: Prisma.WeeklyProductionPlanGetPayload<{
    include: {
      lines: {
        include: {
          days: true
          part: {
            select: {
              partNumber: true
              cycleTime: true
              packaging: true
              line: true
              type: true
              process: true
              models: true
              updatedAt: true
            }
          }
        }
      }
    }
  }>
  previewFingerprint: string
  dailyAllocations: DailyAllocation[]
  configWarnings: string[]
  readinessDetails: PlanningReadinessDetail[]
  weeklySummary: {
    totalMinutes: number
    totalBacklogMinutes: number
    totalBacklogPcs: number
    daysWithOverload: number
    daysWithMasterDataMissing: number
    daysWithForcedOvertime: number
  }
}

function createPreviewFingerprint(
  plan: PlanningResult['plan'],
  dailyAllocations: readonly DailyAllocation[],
  config: Awaited<ReturnType<typeof getStage4PlanningConfig>>,
  allowPartialBoxes: boolean,
  weeklySummary: PlanningResult['weeklySummary'],
  readinessDetails: readonly PlanningReadinessDetail[],
): string {
  const lines = plan.lines
    .map((line) => ({
      id: line.id,
      partNumber: line.partNumber,
      model: line.model,
      line: line.line,
      customerCollectQty: line.customerCollectQty,
      master: {
        line: line.part.line,
        type: line.part.type,
        process: line.part.process,
        models: [...line.part.models].sort(),
        packaging: line.part.packaging,
        cycleTimeSeconds: line.part.cycleTime,
      },
      days: line.days
        .map((day) => ({
          id: day.id,
          collectDate: day.collectDate.toISOString().slice(0, 10),
          customerCollectQty: day.customerCollectQty,
        }))
        .sort((a, b) => a.collectDate.localeCompare(b.collectDate) || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.partNumber.localeCompare(b.partNumber) || a.id.localeCompare(b.id))
  const allocations = dailyAllocations
    .map((day) => ({
      collectDate: day.collectDate,
      productionDate: day.productionDate,
      totalMinutes: day.totalMinutes,
      overloadMinutes: day.overloadMinutes,
      allocationStatus: day.allocationStatus,
      lines: [...day.lines]
        .map((line) => ({
          lineId: line.lineId,
          partNumber: line.partNumber,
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
        }))
        .sort((a, b) => a.partNumber.localeCompare(b.partNumber) || a.lineId.localeCompare(b.lineId)),
      units: ([1, 2] as const).flatMap((shift) =>
        (shift === 1 ? day.s1Units : day.s2Units)
          .map((unit) => ({
            shift,
            partNumber: unit.partNumber,
            sequence: unit.sequence,
            pcs: unit.pcs,
            durationSeconds: unit.durationSeconds,
            isPartial: unit.isPartial,
          }))
          .sort((a, b) =>
            a.partNumber.localeCompare(b.partNumber) || a.sequence - b.sequence),
      ),
      backlogUnits: [...day.backlogUnits]
        .map((unit) => ({
          partNumber: unit.partNumber,
          sequence: unit.sequence,
          pcs: unit.pcs,
          durationSeconds: unit.durationSeconds,
          isPartial: unit.isPartial,
        }))
        .sort((a, b) => a.partNumber.localeCompare(b.partNumber) || a.sequence - b.sequence),
    }))
    .sort((a, b) => a.collectDate.localeCompare(b.collectDate))
  const payload = {
    version: 1,
    plan: {
      id: plan.id,
      revision: plan.revision,
      periodStart: plan.periodStart.toISOString().slice(0, 10),
      periodEnd: plan.periodEnd.toISOString().slice(0, 10),
      lines,
    },
    config: {
      activeShift: config.activeShift,
      shiftCapacity: config.shiftCapacity,
      calendar: {
        source: config.calendar.source,
        workdays: [...config.calendar.workdays].sort((a, b) => a - b),
        holidays: [...config.calendar.holidays].sort(),
        workingOverrides: [...(config.calendar.workingOverrides ?? [])].sort(),
      },
    },
    allowPartialBoxes,
    allocations,
    weeklySummary,
    readinessDetails: readinessDetails.map((detail) => JSON.stringify(detail)).sort(),
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

export type PlanningReadinessDetail =
  | { code: 'SHIFT_CONFIG_AMBIGUOUS'; shift: 1 | 2; activeRows: number }
  | { code: 'SHIFT_CONFIG_INCOMPLETE'; shift: 1 | 2 }
  | { code: 'SHIFT_OVERTIME_LIMIT'; shift: 1 | 2; actualOvertimeMinutes: number; expectedOvertimeMinutes: number }
  | { code: 'NO_ACTIVE_SHIFT' }
  | { code: 'CALENDAR_SOURCE'; source: 'default' }
  | { code: 'CYCLE_TIME_MISSING' | 'PACKAGING_MISSING'; partNumber: string }
  | { code: 'NON_WORKING_DAY'; date: string }
  | { code: 'NO_DAILY_ALLOCATIONS' }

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
async function getActiveShift(client: PlanningClient = prisma) {
  const shifts = await client.shiftConfig.findMany({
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
  readinessDetails: PlanningReadinessDetail[]
} {
  const s1Matches = shifts.filter((s) => isShiftNamed(s.name, SHIFT_NAME_ALIASES.S1))
  const s2Matches = shifts.filter((s) => isShiftNamed(s.name, SHIFT_NAME_ALIASES.S2))
  const warnings: string[] = []
  const readinessDetails: PlanningReadinessDetail[] = []

  if (s1Matches.length > 1) {
    warnings.push(
      `SHIFT_CONFIG_AMBIGUOUS: ${s1Matches.length} active ShiftConfig rows match S1 (` +
      `${s1Matches.map((s) => s.name).join(', ')}). Readiness blocked until duplicates are removed.`
    )
    readinessDetails.push({ code: 'SHIFT_CONFIG_AMBIGUOUS', shift: 1, activeRows: s1Matches.length })
  }
  if (s2Matches.length > 1) {
    warnings.push(
      `SHIFT_CONFIG_AMBIGUOUS: ${s2Matches.length} active ShiftConfig rows match S2 (` +
      `${s2Matches.map((s) => s.name).join(', ')}). Readiness blocked until duplicates are removed.`
    )
    readinessDetails.push({ code: 'SHIFT_CONFIG_AMBIGUOUS', shift: 2, activeRows: s2Matches.length })
  }

  const s1 = s1Matches.length === 1 ? s1Matches[0] : undefined
  const s2 = s2Matches.length === 1 ? s2Matches[0] : undefined

  const computeCapacity = (label: string, shiftNumber: 1 | 2, overtimeLimit: number, shift: typeof s1): ShiftCapacity => {
    if (!shift) return { normal: 0, overtime: 0, max: 0 }
    const { workHours, operatorCount, maxOvertimeMinutes } = shift
    const normal = Math.round(workHours * 60 * operatorCount)
    const overtime = Math.round(maxOvertimeMinutes * operatorCount)
    if (Number.isFinite(maxOvertimeMinutes) && maxOvertimeMinutes > overtimeLimit) {
      warnings.push(
        `SHIFT_OVERTIME_LIMIT: ${label} maxOvertimeMinutes is ${maxOvertimeMinutes} min; maximum is ${overtimeLimit} min.`
      )
      readinessDetails.push({
        code: 'SHIFT_OVERTIME_LIMIT',
        shift: shiftNumber,
        actualOvertimeMinutes: maxOvertimeMinutes,
        expectedOvertimeMinutes: overtimeLimit,
      })
      return { normal: 0, overtime: 0, max: 0 }
    }
    if (!Number.isFinite(normal) || normal <= 0 || workHours <= 0 || operatorCount <= 0 ||
        !Number.isFinite(overtime) || maxOvertimeMinutes < 0) {
      warnings.push(
        `SHIFT_CONFIG_INCOMPLETE: ${label} "${shift.name}" has workHours=${workHours}, ` +
        `operatorCount=${operatorCount}, maxOvertimeMinutes=${maxOvertimeMinutes}. ` +
        'A positive capacity and non-negative overtime are required.'
      )
      readinessDetails.push({ code: 'SHIFT_CONFIG_INCOMPLETE', shift: shiftNumber })
      return { normal: 0, overtime: 0, max: 0 }
    }
    return { normal, overtime, max: normal + overtime }
  }

  const shiftCapacity = {
    s1: computeCapacity('S1', 1, 200, s1),
    s2: computeCapacity('S2', 2, 150, s2),
  }
  const activeShift: ActiveShiftConfig = {
    s1Active: shiftCapacity.s1.max > 0,
    s2Active: shiftCapacity.s2.max > 0,
  }

  // Validate active shifts
  if (!activeShift.s1Active && !activeShift.s2Active) {
    warnings.push('NO_ACTIVE_SHIFT: neither S1 nor S2 has valid active capacity in ShiftConfig')
    readinessDetails.push({ code: 'NO_ACTIVE_SHIFT' })
  }

  return { activeShift, shiftCapacity, warnings, readinessDetails }
}

export async function getStage4PlanningConfig(client: PlanningClient = prisma) {
  const [{ activeShift, shiftCapacity, warnings, readinessDetails }, calendar] = await Promise.all([
    getActiveShift(client),
    loadProductionCalendar(client),
  ])
  if (calendar.source === 'default') {
    warnings.push('CALENDAR_SOURCE: using a preview-only fallback calendar. Configure production-calendar AppSetting.')
    readinessDetails.push({ code: 'CALENDAR_SOURCE', source: 'default' })
  }
  return { activeShift, shiftCapacity, calendar, warnings, readinessDetails }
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
    ...(dailyAllocations.length > 0 && dailyAllocations.every(
      (allocation) => allocation.s1Units.length === 0 && allocation.s2Units.length === 0,
    ) ? ['NO_RELEASABLE_UNITS'] : []),
  ])]
}

export class Stage4ReleaseReadinessError extends Error {
  constructor(public readonly blockers: string[]) {
    super('Stage 4 belum siap dirilis.')
  }
}

type PlanForRelease = Prisma.WeeklyProductionPlanGetPayload<{
  include: { lines: { include: { days: true; part: true } } }
}>

type PlanForScheduledEdit = Prisma.WeeklyProductionPlanGetPayload<{
  include: {
    lines: {
      include: {
        days: { include: { releaseSlots: { include: { queueItems: true } } } }
        part: true
      }
    }
  }
}>

function validateStoredAllocations(plan: PlanForRelease) {
  const blockers: string[] = []
  const snapshots = new Map<string, NonNullable<ReturnType<typeof readReleaseSnapshot>>>()
  const activeLines = plan.lines.filter((line) => line.active)
  for (const line of activeLines) {
    const activeDays = line.days.filter((day) => day.active)
    if (!activeDays.length ||
        activeDays.reduce((total, day) => total + day.customerCollectQty, 0) !== line.customerCollectQty) {
      blockers.push(`ALLOCATION_DEMAND_MISMATCH:${line.partNumber}`)
    }
    for (const day of activeDays) {
      const snapshot = readReleaseSnapshot({ ...day, line })
      if (!snapshot || !['OK', 'OVERLOAD', 'KANBAN_FORCED_OVERTIME'].includes(snapshot.allocationStatus)) {
        blockers.push(`ALLOCATION_SNAPSHOT_REQUIRED:${day.id}`)
        continue
      }
      snapshots.set(day.id, snapshot)
    }
  }
  if (!activeLines.length) blockers.push('NO_DAILY_ALLOCATIONS')
  return { blockers, snapshots }
}

function scheduledEditOwnershipError(plan: PlanForScheduledEdit): string | null {
  const activeLines = plan.lines.filter((line) => line.active)
  const { blockers, snapshots } = validateStoredAllocations(plan)
  if (blockers.length > 0) {
    return `Stored allocation evidence is incomplete; reconcile manually (${blockers.join(', ')}).`
  }
  for (const line of activeLines) {
    for (const day of line.days.filter((item) => item.active)) {
      const snapshot = snapshots.get(day.id)
      if (!snapshot || !day.releaseKey || !day.releasedAt) {
        return `Release ownership is not proven for ${line.partNumber} on ${day.collectDate.toISOString().slice(0, 10)}.`
      }
      const actual: string[] = []
      for (const slot of day.releaseSlots) {
        for (const item of slot.queueItems.filter((queueItem) => !queueItem.archived)) {
          if (slot.partNumber !== snapshot.partNumber ||
              slot.productionDate.toISOString().slice(0, 10) !== snapshot.productionDate ||
              item.partNumber !== snapshot.partNumber ||
              item.productionDate?.toISOString().slice(0, 10) !== snapshot.productionDate ||
              item.targetShift !== slot.targetShift ||
              item.line !== snapshot.line ||
              item.type !== snapshot.type ||
              item.planStatus !== 'planned') {
            return `Release slot evidence is inconsistent for ${line.partNumber} on ${snapshot.productionDate}.`
          }
          actual.push(`${slot.targetShift}|${item.taken}`)
        }
      }
      const expected = snapshot.units.map((unit) => `${unit.shift}|${unit.pcs}`).sort()
      actual.sort()
      if (expected.length !== actual.length || expected.some((unit, index) => unit !== actual[index])) {
        return `Released Kanban evidence does not match the saved allocation for ${line.partNumber} on ${snapshot.productionDate}.`
      }
    }
  }
  return activeLines.length > 0 ? null : 'Scheduled plan has no active production lines.'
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
  planningConfig?: Awaited<ReturnType<typeof getStage4PlanningConfig>>,
  client?: PlanningClient,
): Promise<PlanningResult> {
  if (!client) {
    return prisma.$transaction(
      (tx) => calculatePlanProduction(planId, userId, options, planningConfig, tx),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }
  // Load plan with all lines and days
  const plan = await client.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: {
      lines: {
        include: {
          days: true,
          part: {
            select: {
              partNumber: true,
              cycleTime: true,
              packaging: true,
              line: true,
              type: true,
              process: true,
              models: true,
              updatedAt: true,
            },
          },
        },
      },
    },
  })

  if (plan.status !== 'draft') {
    throw new Error('Only draft plans can be calculated.')
  }

  const config = planningConfig ?? await getStage4PlanningConfig(client)
  return calculateLoadedPlan(plan, options, config)
}

function calculateLoadedPlan(
  plan: PlanningResult['plan'],
  options: { allowPartialBoxes?: boolean },
  planningConfig: Awaited<ReturnType<typeof getStage4PlanningConfig>>,
): PlanningResult {
  const {
    activeShift,
    shiftCapacity,
    calendar,
    warnings: configWarnings,
    readinessDetails: configReadinessDetails,
  } = planningConfig

  const activeLines = plan.lines.filter((line) => line.active)
  const planningLines: PlanningLineInput[] = activeLines.map((line) => ({
    id: line.id,
    partNumber: line.partNumber,
    customerCollectQty: line.customerCollectQty,
    qtyPerKanban: line.part.packaging,
    cycleTimeSeconds: line.part.cycleTime ?? null,
    days: line.days.filter((day) => day.active).map((day) => ({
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

  const readinessDetails = [...configReadinessDetails]
  const seenReadinessDetails = new Set(readinessDetails.map((detail) => JSON.stringify(detail)))
  const addReadinessDetail = (detail: PlanningReadinessDetail) => {
    const key = JSON.stringify(detail)
    if (seenReadinessDetails.has(key)) return
    seenReadinessDetails.add(key)
    readinessDetails.push(detail)
  }
  for (const line of activeLines) {
    const demandedDays = line.days.filter((day) => day.active && day.customerCollectQty > 0)
    if (demandedDays.length === 0) continue
    if (line.part.cycleTime === null || !Number.isFinite(line.part.cycleTime) || line.part.cycleTime <= 0) {
      addReadinessDetail({ code: 'CYCLE_TIME_MISSING', partNumber: line.partNumber })
    }
    if (line.part.packaging === null || !Number.isInteger(line.part.packaging) || line.part.packaging <= 0) {
      addReadinessDetail({ code: 'PACKAGING_MISSING', partNumber: line.partNumber })
    }
    for (const day of demandedDays) {
      const date = day.collectDate.toISOString().slice(0, 10)
      if (!isWorkingDate(date, calendar)) addReadinessDetail({ code: 'NON_WORKING_DAY', date })
    }
  }
  if (dailyAllocations.length === 0) addReadinessDetail({ code: 'NO_DAILY_ALLOCATIONS' })

  const previewFingerprint = createPreviewFingerprint(
    { ...plan, lines: activeLines },
    dailyAllocations,
    { activeShift, shiftCapacity, calendar, warnings: configWarnings, readinessDetails: configReadinessDetails },
    options.allowPartialBoxes ?? false,
    weeklySummary,
    readinessDetails,
  )
  return { plan, previewFingerprint, dailyAllocations, weeklySummary, configWarnings, readinessDetails }
}

export async function calculateScheduledWeeklyPlanEditPreview(
  planId: string,
  input: WeeklyPlanPatchInput,
  planningConfig?: Awaited<ReturnType<typeof getStage4PlanningConfig>>,
  client?: PlanningClient,
): Promise<PlanningResult> {
  if (!client) {
    return prisma.$transaction(
      (tx) => calculateScheduledWeeklyPlanEditPreview(planId, input, planningConfig, tx),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }
  const current = await client.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: {
      lines: {
        include: {
          days: true,
          part: {
            select: {
              partNumber: true, cycleTime: true, packaging: true, line: true,
              type: true, process: true, models: true, updatedAt: true,
            },
          },
        },
      },
    },
  })
  if (current.revision !== input.revision) throw new WeeklyPlanRevisionConflictError()
  if (current.status !== 'approved') throw new Error('Only scheduled plans can be edited.')
  const activeCurrentLines = current.lines.filter((line) => line.active)
  if (activeCurrentLines.length === 0 || activeCurrentLines.some(
    (line) => line.line !== 'Robot G' || line.part.type !== 'Assy',
  )) {
    throw new Error('Only Robot G Assy plans can be edited.')
  }
  const config = planningConfig ?? await getStage4PlanningConfig(client)
  const savedDates = current.lines.flatMap((line) =>
    line.active ? line.days.filter((day) => day.active).map((day) => day.collectDate.toISOString().slice(0, 10)) : [],
  )
  const dates = editCollectDates(
    config.calendar,
    input.periodStart,
    input.periodEnd,
    current.periodStart.toISOString().slice(0, 10),
    current.periodEnd.toISOString().slice(0, 10),
    savedDates,
  )
  if (dates.length === 0) throw new Error('No working days in the selected period.')

  const parts = await client.productionPart.findMany({
    where: { partNumber: { in: input.lines.map((line) => line.partNumber) } },
  })
  const partByNumber = new Map(parts.map((part) => [part.partNumber, part]))
  const workAreas = parts.length === 0 ? [] : await client.workArea.findMany({
    where: { OR: parts.map((part) => ({ line: part.line, type: part.type, process: part.process })) },
    select: { line: true, type: true, process: true },
  })
  const currentLineByNumber = new Map(current.lines.map((line) => [line.partNumber, line]))
  const lines = input.lines.map((line) => {
    const part = partByNumber.get(line.partNumber)
    if (!part || part.line !== 'Robot G' || !isEligibleWeeklyPlanPart(part, workAreas)) {
      throw new WeeklyPlanPartReadinessError(line.partNumber)
    }
    const currentLine = currentLineByNumber.get(line.partNumber)
    const qtyPerKanban = part.packaging ?? currentLine?.qtyPerKanban ?? 1
    const demand = 'days' in line
      ? mapDailyCollectQuantities(line.days, dates, qtyPerKanban)
      : {
          customerCollectQty: line.customerCollectQty,
          distributedDays: distributeDays(line.customerCollectQty, dates, qtyPerKanban),
        }
    const dayByDate = new Map(
      currentLine?.days.filter((day) => day.active)
        .map((day) => [day.collectDate.toISOString().slice(0, 10), day]) ?? [],
    )
    const masterData = lineMasterDataStatus(part.cycleTime)
    return {
      id: currentLine?.id ?? `preview:${part.partNumber}`,
      planId,
      partNumber: part.partNumber,
      model: currentLine?.model ?? part.models[0] ?? '',
      line: currentLine?.line ?? part.line,
      customerCollectQty: demand.customerCollectQty,
      qtyPerKanban,
      qtyPerKanbanSource: part.packaging ? 'packaging' : 'default',
      kanbanRequired: demand.distributedDays.reduce((sum, day) => sum + day.plannedKanban, 0),
      remainderPcs: demand.distributedDays.reduce((sum, day) => sum + day.partialPcs, 0),
      cycleTimeSeconds: part.cycleTime,
      cycleTimeUnit: 'seconds_per_piece',
      masterDataStatus: masterData.status,
      masterDataIssues: masterData.issues,
      active: true,
      days: demand.distributedDays.map((day) => ({
        id: dayByDate.get(day.collectDate)?.id ?? `preview:${part.partNumber}:${day.collectDate}`,
        lineId: currentLine?.id ?? `preview:${part.partNumber}`,
        collectDate: new Date(`${day.collectDate}T00:00:00.000Z`),
        customerCollectQty: day.customerCollectQty,
        plannedKanban: day.plannedKanban,
        partialPcs: day.partialPcs,
        cumulativeQty: day.cumulativeQty,
        active: true,
      })),
      part: {
        partNumber: part.partNumber,
        line: part.line,
        type: part.type,
        process: part.process,
        models: part.models,
        packaging: part.packaging,
        cycleTime: part.cycleTime,
        updatedAt: part.updatedAt,
      },
    }
  })
  const proposedPlan = {
    ...current,
    periodStart: new Date(`${input.periodStart}T00:00:00.000Z`),
    periodEnd: new Date(`${input.periodEnd}T00:00:00.000Z`),
    workingDays: dates.length,
    lines,
  } as unknown as PlanningResult['plan']
  return calculateLoadedPlan(proposedPlan, {}, config)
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
  const targetShift = s1 && s1.totalMinutes > 0 && !s2?.totalMinutes ? 1
    : s2 && s2.totalMinutes > 0 && !s1?.totalMinutes ? 2 : null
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

export class AllocationPlanChangedError extends Error {
  constructor() {
    super('Weekly Plan changed before allocation was saved. Recalculate the draft.')
  }
}

export class WeeklyPlanRevisionConflictError extends Error {
  constructor() {
    super('Weekly plan changed. Reload the latest plan before scheduling.')
  }
}

export class WeeklyPlanPreviewStaleError extends Error {
  constructor() {
    super('Production inputs changed after preview. Recalculate before scheduling.')
  }
}

export class WeeklyPlanPartReadinessError extends Error {
  constructor(partNumber: string) {
    super(`Part ${partNumber} is not an eligible active Robot G Assy part with valid WorkArea and packaging.`)
  }
}

export class WeeklyPlanNumberImmutableError extends Error {
  constructor() {
    super('Plan number cannot be changed after creation.')
  }
}

export class WeeklyPlanScheduleReplayConflictError extends Error {
  constructor() {
    super('The release key was already used with a different schedule request.')
  }
}

export class WeeklyPlanScheduleReconciliationError extends Error {
  constructor(message: string) {
    super(message)
  }
}

export class WeeklyPlanScheduleConflictError extends Error {
  constructor(
    public readonly partNumber: string,
    public readonly productionDate: string,
    public readonly shift: 1 | 2,
  ) {
    super(`A scheduled item already exists for ${partNumber} on ${productionDate} shift ${shift}.`)
  }
}

export class WeeklyPlanQueueEditConflictError extends Error {
  constructor(public readonly blockers: WeeklyPlanQueueEditBlocker[]) {
    super('Jadwal tidak dapat diubah karena pekerjaan sudah lewat, dimulai, atau sedang diproses cetak.')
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
  const config = await getStage4PlanningConfig()
  return prisma.$transaction((tx) =>
    approveWeeklyPlanInTransaction(tx, planId, userId, userName, reason, config))
}

async function approveWeeklyPlanInTransaction(
  tx: Prisma.TransactionClient,
  planId: string,
  userId: string,
  userName: string,
  reason: string | undefined,
  config: Awaited<ReturnType<typeof getStage4PlanningConfig>>,
): Promise<{
  plan: Prisma.WeeklyProductionPlanGetPayload<{
    include: { lines: { include: { days: true } } }
  }>
  approvedOverload: boolean
}> {
  await lockWeeklyPlan(tx, planId)
  const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: { lines: { include: { days: true, part: true } } },
  })

  if (plan.status !== 'draft') {
    throw new Error('Only draft plans can be approved.')
  }

  const { blockers, snapshots } = validateStoredAllocations(plan)
  blockers.push(...config.warnings)
  for (const line of plan.lines.filter((item) => item.active)) {
    const cycleTime = line.part.cycleTime ?? 0
    if (line.customerCollectQty > 0 && (!Number.isFinite(cycleTime) || cycleTime <= 0)) {
      blockers.push(`CYCLE_TIME_MISSING:${line.partNumber}`)
    }
  }
  for (const snapshot of snapshots.values()) {
    if (!isWorkingDate(snapshot.productionDate, config.calendar)) blockers.push(`NON_WORKING_DAY:${snapshot.productionDate}`)
    if ((snapshot.s1Pcs > 0 && !config.activeShift.s1Active) || (snapshot.s2Pcs > 0 && !config.activeShift.s2Active)) {
      blockers.push(`ALLOCATION_SHIFT_INACTIVE:${snapshot.dayId}`)
    }
  }
  if (blockers.length > 0) {
    throw new Error(`Approval blocked: ${blockers.join(', ')}.`)
  }

  // Validate reason for overload
  const hasOverload = [...snapshots.values()].some((snapshot) => snapshot.allocationStatus === 'OVERLOAD')
  if (hasOverload && (!reason || reason.trim().length < 10)) {
    throw new Error('Approval reason required for overload plans (minimum 10 characters).')
  }

  const approvedOverload = hasOverload

  const updated = await tx.weeklyProductionPlan.update({
    where: { id: planId },
    data: {
      status: 'approved',
      revision: { increment: 1 },
      approvedById: userId,
      approvedByName: userName,
      approvedAt: new Date(),
      approvalReason: reason?.trim() || null,
      approvedOverload,
    },
    include: { lines: { include: { days: true } } },
  })
  await appendWeeklyPlanHistoryEvent(tx, {
    planId: updated.id,
    revision: updated.revision,
    action: 'approve',
    actorId: userId,
    actorName: userName,
    changes: {
      summary: {
        reason: reason?.trim() || null,
        approvedOverload,
        days: snapshots.size,
      },
      fields: [{ field: 'status', before: plan.status, after: updated.status }],
    },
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
}

type ReleaseDetail = {
  dayId: string
  partNumber: string
  collectDate: string
  productionDate: string
  plannedQtyPcs: number
  backlogPcs: number
  releasedQty: number
  shiftAllocations: { targetShift: 1 | 2; releasedQty: number }[]
  status: 'success' | 'no-release-needed' | 'blocked-overload'
}

/** Release approved units exactly once. Backlog is never a queue item. */
export async function releasePlanToQueue(
  planId: string,
  userId: string,
  userName: string,
  releaseReason: string,
  requestedKey?: string,
  productionCalendar?: ProductionCalendar,
  transaction?: Prisma.TransactionClient,
): Promise<{
  releasedDays: number
  createdQueueItems: number
  releaseBatch: string
  details: ReleaseDetail[]
}> {
  const calendar = productionCalendar ?? await loadProductionCalendar()
  const release = async (tx: Prisma.TransactionClient) => {
    // Serialise releases per plan: without this lock two concurrent requests can
    // both read releaseKey = null and create duplicate QueueItems.
    await lockWeeklyPlan(tx, planId)

    const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
      where: { id: planId },
      include: { lines: { include: { days: true, part: true } } },
    })

    if (plan.status !== 'approved' || plan.approvedAt === null) {
      throw new Error('Plan must be approved before release.')
    }

    const activeLines = plan.lines.filter((line) => line.active)
    const blockers = new Set<string>()
    for (const line of activeLines) {
      const cycleTime = line.part.cycleTime ?? 0
      if (line.customerCollectQty > 0 && (!Number.isFinite(cycleTime) || cycleTime <= 0)) {
        blockers.add(`CYCLE_TIME_MISSING:${line.partNumber}`)
      }
      for (const day of line.days.filter((item) => item.active)) {
        if ((day.plannedQtyPcs ?? 0) <= 0) continue
        const date = (day.productionDate ?? day.collectDate).toISOString().slice(0, 10)
        if (!isWorkingDate(date, calendar)) blockers.add(`NON_WORKING_DAY:${date}`)
      }
    }
    if (blockers.size > 0) throw new Stage4ReleaseReadinessError([...blockers])

    // One request = one idempotency key. Each day stores `<key>:<dayId>` so the
    // global unique constraint on releaseKey holds for multi-day plans.
    const releaseBatch = requestedKey?.trim() || `REL-${Date.now()}`
    const days = activeLines.flatMap((line) =>
      line.days.filter((day) => day.active).map((day) => ({ ...day, line })))
      .sort((a, b) => a.collectDate.getTime() - b.collectDate.getTime() || a.lineId.localeCompare(b.lineId))
    const existingDays = days.filter((day) => day.releaseKey === `${releaseBatch}:${day.id}`)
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
          shiftAllocations: [],
          status: 'success' as const,
        })),
      }
    }

    if (days.some((day) => day.releaseKey !== null)) {
      throw new Error(
        'Plan already released under a different releaseKey. A-09 reconciliation is required before re-release.'
      )
    }

    const { blockers: snapshotBlockers, snapshots } = validateStoredAllocations(plan)
    if (snapshotBlockers.length > 0) throw new Stage4ReleaseReadinessError(snapshotBlockers)
    const approvedOverload = plan.approvedOverload === true
    const isRobotGPilotPlan = activeLines.length > 0 && activeLines.every(
      (line) => line.line === 'Robot G' && line.part.type === 'Assy',
    )

    let createdQueueItems = 0
    const details: ReleaseDetail[] = []

    for (const day of days) {
      const snapshot = snapshots.get(day.id)!
      const { partNumber, collectDate, productionDate } = snapshot
      const plannedQtyPcs = snapshot.s1Pcs + snapshot.s2Pcs
      const detail = { dayId: day.id, partNumber, collectDate, productionDate, plannedQtyPcs, backlogPcs: day.backlogPcs ?? 0 }
      if (snapshot.allocationStatus === 'OVERLOAD' && !approvedOverload) {
        details.push({ ...detail, releasedQty: 0, shiftAllocations: [], status: 'blocked-overload' })
        continue
      }

      const releaseSlotByShift = new Map<number, string>()
      for (const unit of snapshot.units) {
        let weeklyPlanReleaseSlotId: string | undefined
        if (isRobotGPilotPlan) {
          weeklyPlanReleaseSlotId = releaseSlotByShift.get(unit.shift)
          if (!weeklyPlanReleaseSlotId) {
            const productionDay = new Date(`${productionDate}T00:00:00.000Z`)
            const priorItems = await tx.queueItem.findMany({
              where: {
                partNumber,
                type: 'Assy',
                OR: [
                  { productionDate: productionDay },
                  { productionDate: null, line: 'Robot G', planStatus: 'planned' },
                ],
              },
              select: { targetShift: true, productionDate: true },
            })
            if (priorItems.some((item) =>
              item.productionDate === null || (item.targetShift !== 1 && item.targetShift !== 2),
            )) {
              throw new WeeklyPlanScheduleReconciliationError(
                `Historical queue items for ${partNumber} on ${productionDate} need manual reconciliation.`,
              )
            }
            if (priorItems.some((item) => item.targetShift === unit.shift)) {
              throw new WeeklyPlanScheduleConflictError(partNumber, productionDate, unit.shift)
            }

            const slot = await tx.weeklyPlanReleaseSlot.create({
              data: {
                partNumber,
                productionDate: productionDay,
                targetShift: unit.shift,
                planDayId: day.id,
              },
              select: { id: true },
            }).catch((error: unknown) => {
              const code = error && typeof error === 'object' && 'code' in error
                ? Reflect.get(error, 'code')
                : undefined
              const meta = error && typeof error === 'object' && 'meta' in error
                ? Reflect.get(error, 'meta')
                : undefined
              const target = meta && typeof meta === 'object' && 'target' in meta
                ? Reflect.get(meta, 'target')
                : undefined
              const isSlotUniqueConflict = code === 'P2002' && (
                (Array.isArray(target) && ['partNumber', 'productionDate', 'targetShift'].every((field) => target.includes(field))) ||
                (typeof target === 'string' && target.includes(
                  'WeeklyPlanReleaseSlot_partNumber_productionDate_targetShift_key',
                ))
              )
              if (!isSlotUniqueConflict) throw error
              throw new WeeklyPlanScheduleConflictError(partNumber, productionDate, unit.shift)
            })
            weeklyPlanReleaseSlotId = slot.id
            releaseSlotByShift.set(unit.shift, slot.id)
          }
        }
        const queueNo = await allocateQueueNo(tx)
        await tx.queueItem.create({
          data: {
            no: queueNo,
            partNumber,
            model: snapshot.model,
            type: snapshot.type,
            line: snapshot.line,
            process: snapshot.process,
            targetShift: unit.shift,
            kanban: `${partNumber}-${snapshot.type}-${productionDate}-S${unit.shift}-${queueNo.toString().padStart(4, '0')}`,
            taken: unit.pcs,
            status: 'waiting',
            priority: 'normal',
            collectDate: day.collectDate,
            productionDate: day.productionDate,
            planStatus: 'planned',
            ...(weeklyPlanReleaseSlotId ? { weeklyPlanReleaseSlotId } : {}),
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
        ...detail,
        releasedQty: plannedQtyPcs,
        shiftAllocations: ([1, 2] as const)
          .map((targetShift) => ({ targetShift, releasedQty: targetShift === 1 ? snapshot.s1Pcs : snapshot.s2Pcs }))
          .filter((entry) => entry.releasedQty > 0),
        status: plannedQtyPcs > 0 ? 'success' : 'no-release-needed',
      })
    }

    if (details.some((detail) => detail.status !== 'blocked-overload')) {
      const updated = await tx.weeklyProductionPlan.update({
        where: { id: planId },
        data: { revision: { increment: 1 } },
        select: { revision: true },
      })
      await appendWeeklyPlanHistoryEvent(tx, {
        planId,
        revision: updated.revision,
        action: 'release',
        actorId: userId,
        actorName: userName,
        changes: {
          summary: {
            batch: releaseBatch,
            reason: releaseReason.trim(),
            days: details.filter((detail) => detail.status !== 'blocked-overload').length,
            units: details.reduce((sum, detail) => sum + detail.releasedQty, 0),
            queueItems: createdQueueItems,
          },
          fields: [],
        },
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
  }
  return transaction ? release(transaction) : prisma.$transaction(release)
}

export interface ScheduleWeeklyPlanInput {
  expectedRevision: number
  previewFingerprint: string
  releaseReason: string
  releaseKey: string
  approvalReason?: string
  allowPartialBoxes?: boolean
}

export interface EditScheduledWeeklyPlanInput extends WeeklyPlanPatchInput {
  previewFingerprint: string
}

/** Recalculate, persist, approve, and release Robot G Assy work atomically. */
export async function scheduleWeeklyPlanToQueue(
  planId: string,
  userId: string,
  userName: string,
  input: ScheduleWeeklyPlanInput,
  transaction?: Prisma.TransactionClient,
): Promise<{
  releasedDays: number
  createdQueueItems: number
  releaseBatch: string
  details: ReleaseDetail[]
}> {
  const normalizedInput = {
    ...input,
    releaseKey: input.releaseKey.trim(),
    releaseReason: input.releaseReason.trim(),
    approvalReason: input.approvalReason?.trim() || undefined,
  }
  const releaseBatch = normalizedInput.releaseKey
  const requestFingerprint = createHash('sha256')
    .update(JSON.stringify({
      version: 1,
      expectedRevision: normalizedInput.expectedRevision,
      previewFingerprint: normalizedInput.previewFingerprint,
      releaseKey: normalizedInput.releaseKey,
      releaseReason: normalizedInput.releaseReason,
      approvalReason: normalizedInput.approvalReason ?? null,
      allowPartialBoxes: normalizedInput.allowPartialBoxes ?? false,
    }))
    .digest('hex')

  const execute = async (tx: Prisma.TransactionClient) => {
    await lockWeeklyPlan(tx, planId)
    const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
      where: { id: planId },
      include: { lines: { include: { days: true, part: true } } },
    })
    const activeLines = plan.lines.filter((line) => line.active)
    const days = activeLines.flatMap((line) =>
      line.days.filter((day) => day.active).map((day) => ({ ...day, line })))
      .sort((a, b) => a.collectDate.getTime() - b.collectDate.getTime() || a.lineId.localeCompare(b.lineId))
    const existingDays = days.filter((day) => day.releaseKey === `${releaseBatch}:${day.id}`)

    if (plan.status === 'approved' && days.length > 0 && existingDays.length > 0) {
      if (existingDays.length !== days.length) {
        throw new Error('Plan has a partial release and requires reconciliation.')
      }
      if (plan.scheduleRequestFingerprint !== null) {
        if (plan.scheduleRequestFingerprint !== requestFingerprint) {
          throw new WeeklyPlanScheduleReplayConflictError()
        }
        const details: ReleaseDetail[] = days.map((day) => {
          const snapshot = readReleaseSnapshot(day)
          if (!snapshot) throw new Error(`Released allocation snapshot is invalid for day ${day.id}.`)
          const plannedQtyPcs = snapshot.s1Pcs + snapshot.s2Pcs
          return {
            dayId: day.id,
            partNumber: snapshot.partNumber,
            collectDate: snapshot.collectDate,
            productionDate: snapshot.productionDate,
            plannedQtyPcs,
            backlogPcs: snapshot.backlogPcs ?? day.backlogPcs ?? 0,
            releasedQty: plannedQtyPcs,
            shiftAllocations: ([1, 2] as const)
              .map((targetShift) => ({
                targetShift,
                releasedQty: targetShift === 1 ? snapshot.s1Pcs : snapshot.s2Pcs,
              }))
              .filter((entry) => entry.releasedQty > 0),
            status: plannedQtyPcs > 0 ? 'success' as const : 'no-release-needed' as const,
          }
        })
        return {
          releasedDays: details.filter((detail) => detail.status === 'success').length,
          createdQueueItems: 0,
          releaseBatch,
          details,
        }
      }
      const legacyConfig = await getStage4PlanningConfig(tx)
      return releasePlanToQueue(
        planId, userId, userName, normalizedInput.releaseReason, releaseBatch, legacyConfig.calendar, tx,
      )
    }
    if (plan.revision !== input.expectedRevision) throw new WeeklyPlanRevisionConflictError()
    if (plan.status !== 'draft') throw new Error('Only draft plans can be scheduled.')
    if (plan.lines.length === 0 || plan.lines.some((line) => line.line !== 'Robot G' || line.part.type !== 'Assy')) {
      throw new Error('Only Robot G Assy plans can be scheduled.')
    }

    // ponytail: lock by PN; use date/shift locks only if schedule throughput needs parallelism.
    for (const partNumber of [...new Set(plan.lines.map((line) => line.partNumber))].sort()) {
      await tx.$queryRaw`SELECT "partNumber" FROM "ProductionPart" WHERE "partNumber" = ${partNumber} FOR UPDATE`
    }

    const config = await getStage4PlanningConfig(tx)
    const calculation = await calculatePlanProduction(
      planId,
      userId,
      { allowPartialBoxes: normalizedInput.allowPartialBoxes },
      config,
      tx,
    )
    if (calculation.plan.revision !== input.expectedRevision) throw new WeeklyPlanRevisionConflictError()
    if (calculation.previewFingerprint !== normalizedInput.previewFingerprint) {
      throw new WeeklyPlanPreviewStaleError()
    }
    const blockers = getStage4AllocationBlockers(calculation.dailyAllocations, calculation.configWarnings)
    if (blockers.length > 0) throw new Stage4ReleaseReadinessError(blockers)

    const planLineById = new Map(plan.lines.map((line) => [line.id, line]))
    for (const allocation of calculation.dailyAllocations) {
      for (const allocatedLine of allocation.lines) {
        const planLine = planLineById.get(allocatedLine.lineId)
        if (!planLine) throw new Error(`Plan line ${allocatedLine.lineId} not found.`)
        const productionDate = new Date(`${allocation.productionDate}T00:00:00.000Z`)
        for (const [shift, qty] of [[1, allocatedLine.s1Pcs], [2, allocatedLine.s2Pcs]] as const) {
          if (qty <= 0) continue
          const existing = await tx.queueItem.findFirst({
            where: {
              partNumber: allocatedLine.partNumber,
              line: planLine.line,
              productionDate,
              targetShift: shift,
              planStatus: 'planned',
              archived: false,
            },
            select: { id: true },
          })
          if (existing) {
            throw new WeeklyPlanScheduleConflictError(
              allocatedLine.partNumber,
              allocation.productionDate,
              shift,
            )
          }
        }
      }
    }

    await persistProductionAllocationInTransaction(tx, planId, calculation.dailyAllocations, {
      expectedRevision: normalizedInput.expectedRevision,
      allowPartialBoxes: normalizedInput.allowPartialBoxes,
      actorId: userId,
      actorName: userName,
    })
    await approveWeeklyPlanInTransaction(
      tx, planId, userId, userName, normalizedInput.approvalReason, config,
    )
    const result = await releasePlanToQueue(
      planId, userId, userName, normalizedInput.releaseReason, releaseBatch, config.calendar, tx,
    )
    await tx.weeklyProductionPlan.update({
      where: { id: planId },
      data: { scheduleRequestFingerprint: requestFingerprint },
    })
    return result
  }

  if (transaction) return execute(transaction)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(execute, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? Reflect.get(error, 'code')
        : undefined
      if (code !== 'P2034') throw error
      if (attempt === 1) throw new WeeklyPlanRevisionConflictError()
    }
  }
  throw new WeeklyPlanRevisionConflictError()
}

export async function editScheduledWeeklyPlanToQueue(
  planId: string,
  userId: string,
  userName: string,
  input: EditScheduledWeeklyPlanInput,
): Promise<{
  plan: PlanningResult['plan']
  createdQueueItems: number
  archivedQueueItems: number
}> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        await lockWeeklyPlan(tx, planId)
        const loadPlan = () => tx.weeklyProductionPlan.findUniqueOrThrow({
          where: { id: planId },
          include: {
            lines: {
              include: {
                days: { include: { releaseSlots: { include: { queueItems: true } } } },
                part: true,
              },
            },
          },
        })
        let current = await loadPlan()
        if (current.revision !== input.revision) throw new WeeklyPlanRevisionConflictError()
        if (current.status !== 'approved') throw new Error('Only scheduled plans can be edited.')
        if (input.planNumber !== undefined && input.planNumber !== current.planNumber) {
          throw new WeeklyPlanNumberImmutableError()
        }

        for (const partNumber of [...new Set(input.lines.map((line) => line.partNumber))].sort()) {
          await tx.$queryRaw`SELECT "partNumber" FROM "ProductionPart" WHERE "partNumber" = ${partNumber} FOR UPDATE`
        }
        const config = await getStage4PlanningConfig(tx)
        const preview = await calculateScheduledWeeklyPlanEditPreview(planId, input, config, tx)
        if (preview.previewFingerprint !== input.previewFingerprint) throw new WeeklyPlanPreviewStaleError()
        const readinessBlockers = getStage4AllocationBlockers(preview.dailyAllocations, preview.configWarnings)
        if (readinessBlockers.length > 0) throw new Stage4ReleaseReadinessError(readinessBlockers)

        const queueItemsFromPlan = (plan: typeof current) => plan.lines.flatMap((line) =>
          line.days.flatMap((day) => day.releaseSlots.flatMap((slot) => slot.queueItems)),
        )
        const initialQueueItems = queueItemsFromPlan(current)
        if (initialQueueItems.length > 0) {
          await tx.$queryRaw`SELECT id FROM "QueueItem" WHERE id IN (${Prisma.join(initialQueueItems.map((item) => item.id))}) FOR UPDATE`
          current = await loadPlan()
        }
        const existingQueueItems = queueItemsFromPlan(current)
        const ownershipError = scheduledEditOwnershipError(current)
        if (ownershipError) throw new WeeklyPlanScheduleReconciliationError(ownershipError)
        const desiredUnits: ScheduledQueueUnit[] = preview.dailyAllocations.flatMap((allocation) => [
          ...allocation.s1Units.map((unit) => ({
            partNumber: unit.partNumber,
            productionDate: allocation.productionDate,
            targetShift: 1 as const,
            pcs: unit.pcs,
          })),
          ...allocation.s2Units.map((unit) => ({
            partNumber: unit.partNumber,
            productionDate: allocation.productionDate,
            targetShift: 2 as const,
            pcs: unit.pcs,
          })),
        ])
        const linkedQueueItemIds = new Set(existingQueueItems
          .filter((item) => !item.archived)
          .map((item) => item.id))
        const desiredSlotKeys = [...new Set(desiredUnits.map((unit) =>
          `${unit.partNumber}|${unit.productionDate}|${unit.targetShift}`))]
        for (const key of desiredSlotKeys) {
          const [partNumber, productionDate, shiftText] = key.split('|')
          const unlinkedItems = await tx.queueItem.findMany({
            where: {
              partNumber,
              line: 'Robot G',
              type: 'Assy',
              productionDate: new Date(`${productionDate}T00:00:00.000Z`),
              targetShift: Number(shiftText),
              archived: false,
            },
            select: { id: true },
          })
          if (unlinkedItems.some((item) => !linkedQueueItemIds.has(item.id))) {
            throw new WeeklyPlanScheduleReconciliationError(
              `Unlinked Robot G queue items exist for ${partNumber} on ${productionDate} shift ${shiftText}; reconcile them before editing.`,
            )
          }
        }
        const reconciliation = reconcileWeeklyPlanQueue(existingQueueItems as ScheduledQueueItem[], desiredUnits)
        if (!reconciliation.ok) throw new WeeklyPlanQueueEditConflictError(reconciliation.blockers)

        const slots = current.lines.flatMap((line) => line.days.flatMap((day) => day.releaseSlots))
        const slotByKey = new Map<string, { id: string }>(slots.map((slot) => [
          `${slot.partNumber}|${slot.productionDate.toISOString().slice(0, 10)}|${slot.targetShift}`,
          { id: slot.id },
        ]))
        const newSlotKeys = [...new Set(reconciliation.createUnits.map((unit) =>
          `${unit.partNumber}|${unit.productionDate}|${unit.targetShift}`))]
        for (const key of newSlotKeys) {
          const [partNumber, productionDate, shiftText] = key.split('|')
          const targetShift = Number(shiftText)
          const existingSlot = await tx.weeklyPlanReleaseSlot.findUnique({
            where: {
              partNumber_productionDate_targetShift: {
                partNumber,
                productionDate: new Date(`${productionDate}T00:00:00.000Z`),
                targetShift,
              },
            },
            select: { id: true, planDay: { select: { line: { select: { planId: true } } } } },
          })
          if (existingSlot && existingSlot.planDay.line.planId !== planId) {
            throw new WeeklyPlanScheduleConflictError(partNumber, productionDate, targetShift as 1 | 2)
          }
        }

        const previewLineByNumber = new Map(preview.plan.lines.map((line) => [line.partNumber, line]))
        const currentLineByNumber = new Map(current.lines.map((line) => [line.partNumber, line]))
        const savedLineByNumber = new Map<string, { id: string; createdAt: Date }>()
        const savedDayByKey = new Map<string, Prisma.WeeklyProductionPlanDayGetPayload<{}>>()
        const desiredPartNumbers = new Set(preview.plan.lines.map((line) => line.partNumber))

        for (const [partNumber, oldLine] of currentLineByNumber) {
          if (!desiredPartNumbers.has(partNumber)) {
            if (oldLine.active) {
              await tx.weeklyProductionPlanLine.update({ where: { id: oldLine.id }, data: { active: false } })
            }
            if (oldLine.days.some((day) => day.active)) {
              await tx.weeklyProductionPlanDay.updateMany({
                where: { lineId: oldLine.id, active: true },
                data: { active: false },
              })
            }
          }
        }
        for (const previewLine of preview.plan.lines) {
          const oldLine = currentLineByNumber.get(previewLine.partNumber)
          const masterDataIssues = Array.isArray(previewLine.masterDataIssues)
            ? previewLine.masterDataIssues as Prisma.InputJsonArray
            : Prisma.JsonNull
          const lineData = {
            model: previewLine.model,
            line: previewLine.line,
            customerCollectQty: previewLine.customerCollectQty,
            qtyPerKanban: previewLine.qtyPerKanban,
            qtyPerKanbanSource: previewLine.qtyPerKanbanSource,
            kanbanRequired: previewLine.kanbanRequired,
            remainderPcs: previewLine.remainderPcs,
            cycleTimeSeconds: previewLine.part.cycleTime ?? null,
            cycleTimeUnit: 'seconds_per_piece',
            masterDataStatus: previewLine.masterDataStatus,
            masterDataIssues,
            active: true,
          } satisfies Prisma.WeeklyProductionPlanLineUncheckedUpdateInput
          const savedLine = oldLine
            ? await tx.weeklyProductionPlanLine.update({ where: { id: oldLine.id }, data: lineData })
            : await tx.weeklyProductionPlanLine.create({
                data: { planId, partNumber: previewLine.partNumber, ...lineData },
              })
          savedLineByNumber.set(previewLine.partNumber, { id: savedLine.id, createdAt: savedLine.createdAt })

          const desiredDates = new Set(previewLine.days.map((day) => day.collectDate.toISOString().slice(0, 10)))
          for (const oldDay of oldLine?.days ?? []) {
            const oldDate = oldDay.collectDate.toISOString().slice(0, 10)
            if (oldDay.active && !desiredDates.has(oldDate)) {
              await tx.weeklyProductionPlanDay.update({ where: { id: oldDay.id }, data: { active: false } })
            }
          }
          for (const previewDay of previewLine.days) {
            const date = previewDay.collectDate.toISOString().slice(0, 10)
            const oldDay = oldLine?.days.find((day) => day.collectDate.toISOString().slice(0, 10) === date)
            const dayData = {
              customerCollectQty: previewDay.customerCollectQty,
              plannedKanban: previewDay.plannedKanban,
              partialPcs: previewDay.partialPcs,
              cumulativeQty: previewDay.cumulativeQty,
              active: true,
            }
            const savedDay = oldDay
              ? await tx.weeklyProductionPlanDay.update({ where: { id: oldDay.id }, data: dayData })
              : await tx.weeklyProductionPlanDay.create({
                  data: {
                    lineId: savedLine.id,
                    collectDate: previewDay.collectDate,
                    ...dayData,
                  },
                })
            savedDayByKey.set(`${previewLine.partNumber}|${date}`, savedDay)
          }
        }

        const editedAt = new Date()
        for (const allocation of preview.dailyAllocations) {
          for (const allocationLine of allocation.lines) {
            const line = savedLineByNumber.get(allocationLine.partNumber)
            const day = savedDayByKey.get(`${allocationLine.partNumber}|${allocation.collectDate}`)
            const planLine = previewLineByNumber.get(allocationLine.partNumber)
            if (!line || !day || !planLine) throw new Error(`Allocation row not found for ${allocationLine.partNumber}.`)
            const dayUpdate = buildDayAllocationUpdate(allocation, allocationLine)
            const targetShift = allocationLine.s1Pcs > 0 && allocationLine.s2Pcs === 0
              ? 1
              : allocationLine.s2Pcs > 0 && allocationLine.s1Pcs === 0
                ? 2
                : null
            const snapshot = buildReleaseSnapshot({
              ...day,
              productionDate: new Date(`${allocation.productionDate}T00:00:00.000Z`),
              targetShift,
              allocationStatus: allocation.allocationStatus,
              plannedQtyPcs: allocationLine.plannedQtyPcs,
              backlogPcs: allocationLine.backlogPcs,
              line: {
                planId,
                partNumber: planLine.partNumber,
                line: planLine.line,
                model: planLine.model,
                createdAt: line.createdAt,
                qtyPerKanban: planLine.qtyPerKanban,
                qtyPerKanbanSource: planLine.qtyPerKanbanSource,
                part: {
                  type: planLine.part.type,
                  process: planLine.part.process,
                  packaging: planLine.part.packaging,
                  updatedAt: planLine.part.updatedAt,
                },
              },
            }, allocation, allocationLine, false)
            await tx.weeklyProductionPlanDay.update({
              where: { id: day.id },
              data: {
                ...dayUpdate,
                allocationSnapshot: snapshot,
                releaseKey: day.releaseKey ?? `EDIT-${planId}-R${input.revision + 1}-${day.id}`,
                releasedAt: editedAt,
                active: true,
              },
            })
          }
        }

        const updatedPlan = await tx.weeklyProductionPlan.update({
          where: { id: planId },
          data: {
            periodStart: new Date(`${input.periodStart}T00:00:00.000Z`),
            periodEnd: new Date(`${input.periodEnd}T00:00:00.000Z`),
            workingDays: preview.plan.workingDays,
            notes: input.notes ?? null,
            hasOverload: preview.dailyAllocations.some((allocation) => allocation.allocationStatus === 'OVERLOAD'),
            revision: { increment: 1 },
          },
          select: { revision: true },
        })

        let createdQueueItems = 0
        for (const unit of reconciliation.createUnits) {
          const key = `${unit.partNumber}|${unit.productionDate}|${unit.targetShift}`
          let slotId = slotByKey.get(key)?.id
          if (!slotId) {
            const day = savedDayByKey.get(`${unit.partNumber}|${unit.productionDate}`)
            if (!day) throw new Error(`Release day not found for ${unit.partNumber} on ${unit.productionDate}.`)
            const slot = await tx.weeklyPlanReleaseSlot.create({
              data: {
                partNumber: unit.partNumber,
                productionDate: new Date(`${unit.productionDate}T00:00:00.000Z`),
                targetShift: unit.targetShift,
                planDayId: day.id,
              },
            })
            slotId = slot.id
            slotByKey.set(key, { id: slot.id })
          }
          const line = previewLineByNumber.get(unit.partNumber)!
          const queueNo = await allocateQueueNo(tx)
          await tx.queueItem.create({
            data: {
              no: queueNo,
              partNumber: unit.partNumber,
              model: line.model,
              type: 'Assy',
              line: line.line,
              process: line.part.process,
              targetShift: unit.targetShift,
              kanban: `${unit.partNumber}-Assy-${unit.productionDate}-S${unit.targetShift}-${String(queueNo).padStart(4, '0')}`,
              taken: unit.pcs,
              status: 'waiting',
              priority: 'normal',
              collectDate: new Date(`${unit.productionDate}T00:00:00.000Z`),
              productionDate: new Date(`${unit.productionDate}T00:00:00.000Z`),
              planStatus: 'planned',
              weeklyPlanReleaseSlotId: slotId,
              time: new Date().toTimeString().slice(0, 5),
            },
          })
          createdQueueItems++
        }
        if (reconciliation.archiveIds.length > 0) {
          await tx.queueItem.updateMany({
            where: { id: { in: reconciliation.archiveIds }, archived: false },
            data: { archived: true, archivedAt: editedAt, archivedBy: userName },
          })
        }

        const savedPlan = await tx.weeklyProductionPlan.findUniqueOrThrow({
          where: { id: planId },
          include: {
            lines: {
              include: {
                days: { orderBy: { collectDate: 'asc' } },
                part: { select: { partNumber: true, line: true, type: true, packaging: true, cycleTime: true, status: true } },
              },
            },
          },
        })
        const changes = editWeeklyPlanHistoryChanges(current, savedPlan)
        changes.summary.createdQueueItems = createdQueueItems
        changes.summary.archivedQueueItems = reconciliation.archiveIds.length
        await appendWeeklyPlanHistoryEvent(tx, {
          planId,
          revision: updatedPlan.revision,
          action: 'edit',
          actorId: userId,
          actorName: userName,
          changes,
        })
        await tx.auditLog.create({
          data: {
            title: 'Scheduled production plan edited',
            detail: `${savedPlan.planNumber} · Rev ${updatedPlan.revision} · ${createdQueueItems} added, ${reconciliation.archiveIds.length} archived`,
            type: 'plan',
            line: savedPlan.planNumber,
          },
        })
        return {
          plan: savedPlan as unknown as PlanningResult['plan'],
          createdQueueItems,
          archivedQueueItems: reconciliation.archiveIds.length,
        }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? Reflect.get(error, 'code')
        : undefined
      if (code !== 'P2034') throw error
      if (attempt === 1) throw new WeeklyPlanRevisionConflictError()
    }
  }
  throw new WeeklyPlanRevisionConflictError()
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
  options: {
    overwrite?: boolean
    allowPartialBoxes?: boolean
    expectedRevision?: number
    actorId?: string
    actorName?: string
  } = {}
): Promise<{ daysUpdated: number; hasOverload: boolean }> {
  return prisma.$transaction((tx) =>
    persistProductionAllocationInTransaction(tx, planId, allocations, options))
}

async function persistProductionAllocationInTransaction(
  tx: Prisma.TransactionClient,
  planId: string,
  allocations: DailyAllocation[],
  options: {
    overwrite?: boolean
    allowPartialBoxes?: boolean
    expectedRevision?: number
    actorId?: string
    actorName?: string
  } = {},
): Promise<{ daysUpdated: number; hasOverload: boolean }> {
  const hasOverload = allocations.some((a) => a.allocationStatus === 'OVERLOAD')

  await lockWeeklyPlan(tx, planId)
  const plan = await tx.weeklyProductionPlan.findUniqueOrThrow({
    where: { id: planId },
    include: { lines: { include: { days: true, part: true } } },
  })
  const days = plan.lines.flatMap((line) => line.days.map((day) => ({ ...day, line })))
  if (plan.status !== 'draft' || days.some((day) => day.releaseKey !== null || day.releasedAt !== null) ||
      (options.expectedRevision !== undefined && plan.revision !== options.expectedRevision)) {
    throw new AllocationPlanChangedError()
  }
  for (const line of plan.lines) {
    if (!line.days.length ||
        line.days.reduce((total, day) => total + day.customerCollectQty, 0) !== line.customerCollectQty) {
      throw new Error(`Allocation demand mismatch for ${line.partNumber}.`)
    }
  }

  if (!options.overwrite) {
    const alreadyAllocated = days.filter((d) => d.allocationStatus !== null || d.allocationSnapshot !== null)
    if (alreadyAllocated.length > 0) {
      throw new DuplicateAllocationError(alreadyAllocated.map((d) => d.id))
    }
  }

  const dayByKey = new Map(
    days.map((d) => [`${d.lineId}|${d.collectDate.toISOString().slice(0, 10)}`, d])
  )

  for (const alloc of allocations) {
    for (const line of alloc.lines) {
      const key = `${line.lineId}|${alloc.collectDate}`
      const day = dayByKey.get(key)
      if (!day) {
        throw new Error(
          `Day row not found for line ${line.lineId} on ${alloc.collectDate}.`
        )
      }
      const allocationSnapshot = buildReleaseSnapshot({
        ...day,
        productionDate: new Date(`${alloc.productionDate}T00:00:00.000Z`),
        allocationStatus: alloc.allocationStatus,
        plannedQtyPcs: line.plannedQtyPcs,
        backlogPcs: line.backlogPcs,
      }, alloc, line, options.allowPartialBoxes ?? false)
      const targetShift = line.s1Pcs > 0 && line.s2Pcs === 0 ? 1 : line.s2Pcs > 0 && line.s1Pcs === 0 ? 2 : null
      await tx.weeklyProductionPlanDay.update({
        where: { id: day.id },
        data: { ...buildDayAllocationUpdate(alloc, line), targetShift, allocationSnapshot },
      })
      dayByKey.delete(key)
    }
  }
  if (!days.length || dayByKey.size > 0) throw new Error('Allocation must cover every plan day exactly once.')

  const updated = await tx.weeklyProductionPlan.update({
    where: { id: planId },
    data: { hasOverload, revision: { increment: 1 } },
    select: { revision: true },
  })
  await appendWeeklyPlanHistoryEvent(tx, {
    planId,
    revision: updated.revision,
    action: options.overwrite ? 'overwrite' : 'persist',
    actorId: options.actorId ?? null,
    actorName: options.actorName ?? 'System',
    changes: {
      summary: {
        days: days.length,
        units: allocations.reduce(
          (sum, allocation) => sum + allocation.lines.reduce((lineSum, line) => lineSum + line.plannedQtyPcs, 0),
          0,
        ),
      },
      fields: [],
    },
  })

  return { daysUpdated: days.length, hasOverload }
}
