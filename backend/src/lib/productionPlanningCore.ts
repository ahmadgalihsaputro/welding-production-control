/**
 * Production Planning Core — Stage 4
 *
 * Pure allocation math shared by the Prisma-backed production service and the
 * isolated demo server. No database, no request context, no side effects.
 *
 * Implements Stage 1 Revisi 3:
 * - Section 10: Load leveling, multi-part aggregation, backlog
 * - Section 11: Shift balancing (normal/overtime/overload)
 * - Section 12: Discrete kanban allocation, subset-sum DP, overload DP, tie-break
 * - Section 13: Spare capacity definitions
 */

import type { ActiveShiftConfig } from './kanbanAllocation.js'
import {
  KanbanUnit,
  ShiftAllocation,
  buildKanbanUnits,
} from './kanbanAllocation.js'
import { DEFAULT_PRODUCTION_CALENDAR, isWorkingDate } from './productionCalendar.js'

/**
 * Shift capacity configuration from database.
 */
export interface ShiftCapacity {
  /** Normal capacity in minutes (workHours × 60 × operatorCount) */
  normal: number
  /** Maximum overtime in minutes (maxOvertimeMinutes × operatorCount) */
  overtime: number
  /** Total max capacity: normal + overtime */
  max: number
}

// Default shift capacities (Stage 1 business rule).
// These are used when DB shift config is unavailable or in demo mode.
export const SHIFT_CAPACITY_S1 = { NORMAL: 480, OVERTIME: 200, MAX: 680 }
export const SHIFT_CAPACITY_S2 = { NORMAL: 420, OVERTIME: 150, MAX: 570 }

/**
 * Default shift capacities (Stage 1 business rule).
 * These are used when DB shift config is unavailable or in demo mode.
 */
export const DEFAULT_SHIFT_CAPACITY: { s1: ShiftCapacity; s2: ShiftCapacity } = {
  s1: { normal: 480, overtime: 200, max: 680 },
  s2: { normal: 420, overtime: 150, max: 570 },
}

const MAX_CAPACITY = DEFAULT_SHIFT_CAPACITY.s1.max + DEFAULT_SHIFT_CAPACITY.s2.max // 1250

/**
 * Calculate shift balance for a given total minutes.
 * Returns the optimal allocation across Shift 1 and Shift 2.
 *
 * Based on Stage 1 algorithms:
 * - Normal phase: M <= 900, balance between shifts
 * - Overtime phase: 900 < M < 1250, include overtime
 * - Max capacity: M = 1250, both shifts at max
 * - Overload phase: M > 1250, both shifts at max, remainder is overload
 */
export function calculateShiftBalance(
  totalMinutes: number,
  capacity: { s1: ShiftCapacity; s2: ShiftCapacity } = DEFAULT_SHIFT_CAPACITY
): {
  targetShift: 1 | 2
  normalMinutes: number
  overtimeMinutes: number
  totalMinutes: number
  isOverload: boolean
  isOvertime: boolean
} {
  const S1_NORMAL = capacity.s1.normal
  const S2_NORMAL = capacity.s2.normal
  const S1_MAX = capacity.s1.max
  const S2_MAX = capacity.s2.max
  const S1_OVERTIME = capacity.s1.overtime
  const S2_OVERTIME = capacity.s2.overtime
  const MAX_CAPACITY_LOCAL = S1_MAX + S2_MAX

  // Phase 1: Overload (M > MAX_CAPACITY)
  if (totalMinutes > MAX_CAPACITY_LOCAL) {
    return {
      targetShift: 2,
      normalMinutes: S2_NORMAL,
      overtimeMinutes: S2_OVERTIME,
      totalMinutes: MAX_CAPACITY_LOCAL,
      isOverload: true,
      isOvertime: true,
    }
  }

  // Phase 2: Max capacity (M = MAX_CAPACITY exactly)
  if (totalMinutes === MAX_CAPACITY_LOCAL) {
    return {
      targetShift: 2,
      normalMinutes: S2_NORMAL,
      overtimeMinutes: S2_OVERTIME,
      totalMinutes,
      isOverload: false,
      isOvertime: true,
    }
  }

  // Phase 3: Overtime (sum of normals < M < MAX_CAPACITY)
  const normalSum = S1_NORMAL + S2_NORMAL
  if (totalMinutes > normalSum) {
    const R = totalMinutes - normalSum

    let OT1: number, OT2: number
    if (R <= 50) {
      OT1 = R
      OT2 = 0
    } else {
      OT1 = (R + 50) / 2
      OT2 = (R - 50) / 2
    }

    return {
      targetShift: 1,
      normalMinutes: S1_NORMAL,
      overtimeMinutes: OT1,
      totalMinutes,
      isOverload: false,
      isOvertime: true,
    }
  }

  // Phase 4: Normal phase (M <= normalSum)
  let targetS1: number, targetS2: number

  if (totalMinutes < 60) {
    targetS1 = totalMinutes
    targetS2 = 0
  } else {
    targetS1 = (totalMinutes + 60) / 2
    targetS2 = (totalMinutes - 60) / 2
  }

  return {
    targetShift: 1,
    normalMinutes: targetS1,
    overtimeMinutes: 0,
    totalMinutes,
    isOverload: false,
    isOvertime: false,
  }
}

/**
 * Calculate spare capacity minutes for a given allocation.
 */
export function calculateSpares(
  targetShift: 1 | 2,
  normalMinutes: number,
  overtimeMinutes: number,
  capacity: { s1: ShiftCapacity; s2: ShiftCapacity } = DEFAULT_SHIFT_CAPACITY
): {
  normalSpareMinutes: number
  overtimeSpareMinutes: number
  totalSpareMinutes: number
} {
  const cap = targetShift === 1 ? capacity.s1 : capacity.s2
  const normalSpare = cap.normal - normalMinutes
  const overtimeSpare = cap.overtime - overtimeMinutes
  return {
    normalSpareMinutes: Math.max(0, normalSpare),
    overtimeSpareMinutes: Math.max(0, overtimeSpare),
    totalSpareMinutes: cap.max - normalMinutes - overtimeMinutes,
  }
}

/**
 * Per-part, per-shift allocation detail.
 */
export interface PartShiftAllocation {
  partNumber: string
  shift: 1 | 2
  units: KanbanUnit[]
  totalPcs: number
  totalMinutes: number
  normalMinutes: number
  overtimeMinutes: number
}

/**
 * Production planning result for a single day with all lines allocated.
 * Per Stage 1 §13: separate normal/overline/total spare per shift.
 */
export interface DailyAllocation {
  collectDate: string
  productionDate: string
  totalMinutes: number
  overloadMinutes: number
  allocationStatus:
    | 'OK'
    | 'MASTER_DATA_MISSING'
    | 'KANBAN_FORCED_OVERTIME'
    | 'OVERLOAD'
    | 'NO_ACTIVE_SHIFT'
  warnings: string[]
  masterDataIssues: string[]
  /** Kanban units assigned to S1 on this day */
  s1Units: KanbanUnit[]
  /** Kanban units assigned to S2 on this day */
  s2Units: KanbanUnit[]
  /** Kanban units deferred to backlog on this day */
  backlogUnits: KanbanUnit[]
  /** S1 shift allocation summary */
  s1Allocation: ShiftAllocation | null
  /** S2 shift allocation summary */
  s2Allocation: ShiftAllocation | null
  /** Per-part breakdown: partNumber → shift → allocation */
  partShiftAllocations: PartShiftAllocation[]
  lines: {
    lineId: string
    partNumber: string
    plannedQtyPcs: number
    totalMinutes: number
    cycleTimeSeconds: number | null
    masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
    s1Pcs: number
    s2Pcs: number
    backlogPcs: number
    qtyPerKanban: number | null
    fullKanbanCount: number
    partialKanbanCount: number
    packagingBacklogPcs: number
  }[]
}

export type WeeklySummary = {
  totalMinutes: number
  totalBacklogMinutes: number
  totalBacklogPcs: number
  daysWithOverload: number
  daysWithMasterDataMissing: number
  daysWithForcedOvertime: number
}

export interface PlanningDayInput {
  id: string
  lineId: string
  collectDate: string
  customerCollectQty: number
}

export interface PlanningLineInput {
  id: string
  partNumber: string
  customerCollectQty: number
  qtyPerKanban: number | null
  cycleTimeSeconds: number | null
  days: PlanningDayInput[]
}

export interface PlanningOptions {
  activeShift?: ActiveShiftConfig
  shiftCapacity?: { s1: ShiftCapacity; s2: ShiftCapacity }
  allowPartialBoxes?: boolean
  workdays?: number[]
  holidays?: string[]
  workingOverrides?: string[]
}

/**
 * Determine the phase for a given total minutes value.
 */
function determinePhase(
  totalMinutes: number,
  capacity: { s1: ShiftCapacity; s2: ShiftCapacity } = DEFAULT_SHIFT_CAPACITY
): 'normal' | 'overtime' | 'overload' {
  const maxCapacity = capacity.s1.max + capacity.s2.max
  const normalSum = capacity.s1.normal + capacity.s2.normal
  if (totalMinutes > maxCapacity) return 'overload'
  if (totalMinutes > normalSum) return 'overtime'
  return 'normal'
}

/**
 * Capacity cap for a shift configuration: single-shift days cap at that
 * shift's max, dual-shift days at the combined maximum (Stage 1 §11.4).
 * Regression guard: single-shift overload must NOT be silently zeroed by
 * comparing against the combined 1250.
 */
export function resolveCapMinutes(
  activeShift: ActiveShiftConfig,
  capacity: { s1: ShiftCapacity; s2: ShiftCapacity } = DEFAULT_SHIFT_CAPACITY
): number {
  if (!activeShift.s1Active && !activeShift.s2Active) return 0
  if (!activeShift.s2Active) return capacity.s1.max
  if (!activeShift.s1Active) return capacity.s2.max
  return capacity.s1.max + capacity.s2.max
}

/**
 * Build shift allocation from a list of units.
 */
function buildShiftAllocationFromUnits(
  shift: 1 | 2,
  units: KanbanUnit[],
  capacity: { s1: ShiftCapacity; s2: ShiftCapacity } = DEFAULT_SHIFT_CAPACITY
): ShiftAllocation {
  const cap = shift === 1 ? capacity.s1 : capacity.s2
  const totalSeconds = units.reduce((sum, u) => sum + u.durationSeconds, 0)
  const totalMinutes = totalSeconds / 60

  const normalMinutes = Math.min(totalMinutes, cap.normal)
  const overtimeMinutes = Math.max(0, totalMinutes - cap.normal)

  return {
    shift,
    units,
    totalSeconds,
    totalMinutes,
    normalMinutes,
    overtimeMinutes,
    normalSpareMinutes: Math.max(0, cap.normal - normalMinutes),
    overtimeSpareMinutes: Math.max(0, cap.overtime - overtimeMinutes),
    totalSpareMinutes: Math.max(0, cap.max - totalMinutes),
  }
}

/**
 * Calculate production allocation for a set of weekly plan lines.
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
export function computePlanAllocations(
  planLines: PlanningLineInput[],
  options: PlanningOptions = {}
): { dailyAllocations: DailyAllocation[]; weeklySummary: WeeklySummary } {
  const activeShift = options.activeShift ?? { s1Active: true, s2Active: true }
  const capacity = options.shiftCapacity ?? DEFAULT_SHIFT_CAPACITY
  const calendar = {
    workdays: options.workdays ?? DEFAULT_PRODUCTION_CALENDAR.workdays,
    holidays: options.holidays ?? DEFAULT_PRODUCTION_CALENDAR.holidays,
    workingOverrides: options.workingOverrides,
  }
  const daysByDate = new Map<string, PlanningDayInput[]>()
  const lineById = new Map<string, PlanningLineInput>()

  for (const line of planLines) {
    lineById.set(line.id, line)
    for (const day of line.days) {
      if (!daysByDate.has(day.collectDate)) {
        daysByDate.set(day.collectDate, [])
      }
      daysByDate.get(day.collectDate)!.push(day)
    }
  }

  // Keep each unit on its collect date. Stage 4 preview balances shift PCS across dates.
  const unitsByDate = new Map<string, KanbanUnit[]>()
  const unitToLineId = new Map<KanbanUnit, string>()
  const packagingBacklogByDate = new Map<string, Map<string, number>>()

  for (const [collectDate, days] of daysByDate) {
    const dateUnits: KanbanUnit[] = []
    const datePackagingBacklog = new Map<string, number>()

    for (const day of days) {
      const line = lineById.get(day.lineId)
      if (!line) continue

      const result = buildKanbanUnits({
        partNumber: line.partNumber,
        customerCollectQty: day.customerCollectQty,
        qtyPerKanban: line.qtyPerKanban,
        cycleTimeSeconds: line.cycleTimeSeconds ?? null,
        deadline: collectDate,
        allowPartial: options.allowPartialBoxes ?? false,
      })
      for (const unit of result.units) {
        unitToLineId.set(unit, day.lineId)
      }
      dateUnits.push(...result.units)
      if (result.unallocatedPcs > 0) datePackagingBacklog.set(day.lineId, result.unallocatedPcs)
    }
    unitsByDate.set(collectDate, dateUnits)
    packagingBacklogByDate.set(collectDate, datePackagingBacklog)
  }

  const sortedDates = [...unitsByDate.keys()].sort()
  const assigned = new Map<string, { s1: KanbanUnit[]; s2: KanbanUnit[]; backlog: KanbanUnit[] }>()
  const shiftPcs = { s1: 0, s2: 0 }
  const shiftSeconds = new Map<string, { s1: number; s2: number }>()
  for (const date of sortedDates) {
    const s1: KanbanUnit[] = []
    const s2: KanbanUnit[] = []
    const backlog: KanbanUnit[] = []
    const usage = { s1: 0, s2: 0 }
    const workingDay = isWorkingDate(date, calendar)
    const shifts = {
      s1: workingDay && activeShift.s1Active,
      s2: workingDay && activeShift.s2Active,
    }
    const units = [...unitsByDate.get(date)!].sort((a, b) =>
      a.partNumber.localeCompare(b.partNumber) || a.sequence - b.sequence
    )
    for (const unit of units) {
      const preferred = shiftPcs.s1 <= shiftPcs.s2 ? 's1' : 's2'
      const other = preferred === 's1' ? 's2' : 's1'
      const fits = (shift: 's1' | 's2') =>
        shifts[shift] && usage[shift] + unit.durationSeconds <= capacity[shift].max * 60
      const selected = fits(preferred) ? preferred : fits(other) ? other : null
      if (!selected) {
        backlog.push(unit)
        continue
      }
      ;(selected === 's1' ? s1 : s2).push(unit)
      usage[selected] += unit.durationSeconds
      shiftPcs[selected] += unit.pcs
    }
    assigned.set(date, { s1, s2, backlog })
    shiftSeconds.set(date, usage)
  }

  const dailyAllocations: DailyAllocation[] = []
  for (const productionDate of sortedDates) {
    const collectDate = productionDate
    const units = unitsByDate.get(collectDate)!
    const { s1: allocatedS1, s2: allocatedS2, backlog: backlogUnits } = assigned.get(collectDate)!
    const packagingBacklog = packagingBacklogByDate.get(collectDate)!
    const totalSeconds = units.reduce((sum, unit) => sum + unit.durationSeconds, 0)
    const totalMinutes = totalSeconds / 60
    const workingDay = isWorkingDate(productionDate, calendar)
    const noCapacity = !workingDay || (!activeShift.s1Active && !activeShift.s2Active)
    const backlogSeconds = backlogUnits.reduce((sum, unit) => sum + unit.durationSeconds, 0)
    const capacityBacklogPcs = backlogUnits.reduce((sum, unit) => sum + unit.pcs, 0)
    const packagingBacklogPcs = [...packagingBacklog.values()].reduce((sum, pcs) => sum + pcs, 0)
    const isOverload = capacityBacklogPcs > 0 && !noCapacity
    const overloadMinutes = isOverload ? backlogSeconds / 60 : 0
    const s1Alloc = allocatedS1.length ? buildShiftAllocationFromUnits(1, allocatedS1, capacity) : null
    const s2Alloc = allocatedS2.length ? buildShiftAllocationFromUnits(2, allocatedS2, capacity) : null

    // Build per-part, per-shift breakdown
    const partShiftAllocations: PartShiftAllocation[] = []
    const partMap = new Map<string, { s1: KanbanUnit[]; s2: KanbanUnit[] }>()

    for (const u of allocatedS1) {
      if (!partMap.has(u.partNumber)) partMap.set(u.partNumber, { s1: [], s2: [] })
      partMap.get(u.partNumber)!.s1.push(u)
    }
    for (const u of allocatedS2) {
      if (!partMap.has(u.partNumber)) partMap.set(u.partNumber, { s1: [], s2: [] })
      partMap.get(u.partNumber)!.s2.push(u)
    }

    for (const [partNumber, shifts] of partMap) {
      const s1Units = shifts.s1
      const s2Units = shifts.s2
      const s1Seconds = s1Units.reduce((sum, u) => sum + u.durationSeconds, 0)
      const s2Seconds = s2Units.reduce((sum, u) => sum + u.durationSeconds, 0)

      partShiftAllocations.push({
        partNumber,
        shift: 1,
        units: s1Units,
        totalPcs: s1Units.reduce((sum, u) => sum + u.pcs, 0),
        totalMinutes: s1Seconds / 60,
        normalMinutes: Math.min(s1Seconds / 60, capacity.s1.normal),
        overtimeMinutes: Math.max(0, s1Seconds / 60 - capacity.s1.normal),
      })
      partShiftAllocations.push({
        partNumber,
        shift: 2,
        units: s2Units,
        totalPcs: s2Units.reduce((sum, u) => sum + u.pcs, 0),
        totalMinutes: s2Seconds / 60,
        normalMinutes: Math.min(s2Seconds / 60, capacity.s2.normal),
        overtimeMinutes: Math.max(0, s2Seconds / 60 - capacity.s2.normal),
      })
    }

    // Sort by partNumber then shift
    partShiftAllocations.sort((a, b) => {
      if (a.partNumber !== b.partNumber) return a.partNumber < b.partNumber ? -1 : 1
      return a.shift - b.shift
    })

    // Build line-level breakdown from the units actually present on this
    // production date (post-leveling), grouped by owning line.
    const allocatedS1Set = new Set(allocatedS1)
    const allocatedS2Set = new Set(allocatedS2)
    const backlogSet = new Set(backlogUnits)
    const lines = Array.from(lineById.values()).map((line) => {
      const lineUnits = units.filter((u) => unitToLineId.get(u) === line.id)
      const fullKanbanCount = lineUnits.filter((unit) =>
        !unit.isPartial && (allocatedS1Set.has(unit) || allocatedS2Set.has(unit))
      ).length
      const partialKanbanCount = lineUnits.filter((unit) =>
        unit.isPartial && (allocatedS1Set.has(unit) || allocatedS2Set.has(unit))
      ).length
      const lineS1Pcs = lineUnits.filter((u) => allocatedS1Set.has(u)).reduce(
        (sum, u) => sum + u.pcs,
        0
      )
      const lineS2Pcs = lineUnits.filter((u) => allocatedS2Set.has(u)).reduce(
        (sum, u) => sum + u.pcs,
        0
      )
      const lineBacklogPcs = lineUnits.filter((u) => backlogSet.has(u)).reduce(
        (sum, u) => sum + u.pcs,
        0
      ) + (packagingBacklog.get(line.id) ?? 0)
      const lineSeconds = lineUnits.reduce((sum, u) => sum + u.durationSeconds, 0)

      const cycleTimeSeconds = line.cycleTimeSeconds ?? null
      const packagingValid = Number.isInteger(line.qtyPerKanban) && (line.qtyPerKanban ?? 0) > 0
      return {
        lineId: line.id,
        partNumber: line.partNumber,
        plannedQtyPcs: lineS1Pcs + lineS2Pcs,
        totalMinutes: lineSeconds / 60,
        cycleTimeSeconds,
        masterDataStatus: (Number.isFinite(cycleTimeSeconds) && (cycleTimeSeconds ?? 0) > 0 && packagingValid ? 'OK' : 'MASTER_DATA_MISSING') as 'OK' | 'MASTER_DATA_MISSING',
        s1Pcs: lineS1Pcs,
        s2Pcs: lineS2Pcs,
        backlogPcs: lineBacklogPcs,
        qtyPerKanban: line.qtyPerKanban,
        fullKanbanCount,
        partialKanbanCount,
        packagingBacklogPcs: packagingBacklog.get(line.id) ?? 0,
      }
    })

    // Collect master data issues
    const masterDataIssues: string[] = []
    for (const day of daysByDate.get(collectDate) ?? []) {
      const line = lineById.get(day.lineId)
      if (!line || day.customerCollectQty <= 0) continue
      if (!Number.isFinite(line.cycleTimeSeconds) || (line.cycleTimeSeconds ?? 0) <= 0) {
        masterDataIssues.push(`CYCLE_TIME_MISSING:${line.partNumber}`)
      }
      if (!Number.isInteger(line.qtyPerKanban) || (line.qtyPerKanban ?? 0) < 1) {
        masterDataIssues.push(`PACKAGING_MISSING:${line.partNumber}`)
      }
    }

    // Determine allocation status
    let allocationStatus: DailyAllocation['allocationStatus'] = 'OK'
    if (masterDataIssues.length > 0) {
      allocationStatus = 'MASTER_DATA_MISSING'
    } else if (noCapacity) {
      allocationStatus = 'NO_ACTIVE_SHIFT'
    } else if (isOverload) {
      allocationStatus = 'OVERLOAD'
    }

    const allWarnings = !workingDay ? ['NON_WORKING_DAY: Tidak ada kapasitas produksi.'] :
      noCapacity ? ['NO_ACTIVE_SHIFT: neither S1 nor S2 is active'] :
        isOverload ? ['OVERLOAD: Kanban tidak muat pada kapasitas shift tanggal ini.'] : []

    dailyAllocations.push({
      collectDate,
      productionDate,
      totalMinutes,
      overloadMinutes,
      allocationStatus,
      warnings: allWarnings,
      masterDataIssues: masterDataIssues.length > 0 ? masterDataIssues : [],
      s1Units: allocatedS1,
      s2Units: allocatedS2,
      backlogUnits,
      s1Allocation: s1Alloc,
      s2Allocation: s2Alloc,
      partShiftAllocations,
      lines,
    })
  }

  // Weekly summary
  const weeklySummary: WeeklySummary = {
    totalMinutes: dailyAllocations.reduce((sum, d) => sum + d.totalMinutes, 0),
    totalBacklogMinutes: dailyAllocations.reduce(
      (sum, d) => sum + d.backlogUnits.reduce((s, u) => s + u.durationSeconds, 0) / 60,
      0
    ),
    totalBacklogPcs: dailyAllocations.reduce(
      (sum, d) => sum + d.lines.reduce((lineSum, line) => lineSum + line.backlogPcs, 0),
      0
    ),
    daysWithOverload: dailyAllocations.filter((d) => d.allocationStatus === 'OVERLOAD').length,
    daysWithMasterDataMissing: dailyAllocations.filter(
      (d) => d.allocationStatus === 'MASTER_DATA_MISSING'
    ).length,
    daysWithForcedOvertime: dailyAllocations.filter(
      (d) => d.allocationStatus === 'KANBAN_FORCED_OVERTIME'
    ).length,
  }

  return { dailyAllocations, weeklySummary }
}
