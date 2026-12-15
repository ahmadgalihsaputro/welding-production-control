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
  allocateDayToShifts,
  selectBacklogDP,
  loadLevelingDays,
} from './kanbanAllocation.js'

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
  qtyPerKanban: number
  cycleTimeSeconds: number | null
  days: PlanningDayInput[]
}

export interface PlanningOptions {
  activeShift?: ActiveShiftConfig
  shiftCapacity?: { s1: ShiftCapacity; s2: ShiftCapacity }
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

  // Group days by collect date (Stage 1 §10.1: M is per production date)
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

  // Build kanban units per date (Stage 1 §10.1a steps 1-3)
  const unitsByDate = new Map<string, KanbanUnit[]>()
  // Unit object → owning line id. Unit objects keep their identity through
  // load leveling and shift/backlog DP, so this map stays valid after leveling.
  const unitToLineId = new Map<KanbanUnit, string>()

  for (const [collectDate, days] of daysByDate) {
    const dateUnits: KanbanUnit[] = []

    for (const day of days) {
      const line = lineById.get(day.lineId)
      if (!line) continue

      const cycleTimeSeconds = line.cycleTimeSeconds ?? null
      const qtyPerKanban = line.qtyPerKanban

      const result = buildKanbanUnits({
        partNumber: line.partNumber,
        customerCollectQty: day.customerCollectQty,
        qtyPerKanban,
        cycleTimeSeconds,
        deadline: collectDate,
      })

      for (const unit of result.units) {
        unitToLineId.set(unit, day.lineId)
      }

      dateUnits.push(...result.units)
    }

    unitsByDate.set(collectDate, dateUnits)
  }

  // Load leveling between days (Stage 1 §10.2)
  // Note: productionDate = collectDate until A-06 is accepted
  const { dayAllocations: leveledDays, warnings: levelingWarnings } = loadLevelingDays({
    unitsByDate,
    workdays: options.workdays ?? [1, 2, 3, 4, 5, 6],
    holidays: options.holidays ?? [],
  })

  const capacity = options.shiftCapacity ?? DEFAULT_SHIFT_CAPACITY

  const dailyAllocations: DailyAllocation[] = []

  for (const [productionDate, dayAlloc] of leveledDays) {
    const collectDate = productionDate // Until A-06 decided
    const units = dayAlloc.units
    const totalSeconds = units.reduce((sum: number, u: KanbanUnit) => sum + u.durationSeconds, 0)
    const totalMinutes = totalSeconds / 60
    const phase = determinePhase(totalMinutes, capacity)

    // Allocate units to shifts (Stage 1 §11 + §12)
    const shiftResult = allocateDayToShifts({
      units,
      totalMinutes,
      phase,
      activeShift,
      capacity,
    })

    // Handle overload with DP backlog selection (Stage 1 §12.4)
    // Stage 1 §10.4: backlog only when the day is overloaded; otherwise
    // every unit is allocated and backlog is empty.
    let backlogUnits: KanbanUnit[] = []
    let allocatedS1 = shiftResult.s1Units
    let allocatedS2 = shiftResult.s2Units
    let backlogSeconds = 0
    let backlogPcs = 0

    // Single-shift overload caps at that shift's max, not the combined max
    const capMinutes = resolveCapMinutes(activeShift, capacity)
    const isOverload = phase === 'overload' || shiftResult.warnings.some((w) => w.includes('OVERLOAD'))

    if (isOverload) {
      const excessMinutes = Math.max(0, totalMinutes - capMinutes)
      const backlogResult = selectBacklogDP({
        units: shiftResult.s1Units.concat(shiftResult.s2Units),
        excessMinutes,
      })
      backlogUnits = backlogResult.backlogUnits
      allocatedS1 = backlogResult.allocatedUnits.filter(
        (u) => shiftResult.s1Units.includes(u)
      )
      allocatedS2 = backlogResult.allocatedUnits.filter(
        (u) => shiftResult.s2Units.includes(u)
      )
      backlogSeconds = backlogResult.backlogSeconds
      backlogPcs = backlogResult.backlogPcs
    }

    // Rebuild shift allocations after backlog selection
    const s1Alloc = allocatedS1.length > 0
      ? buildShiftAllocationFromUnits(1, allocatedS1, capacity)
      : null
    const s2Alloc = allocatedS2.length > 0
      ? buildShiftAllocationFromUnits(2, allocatedS2, capacity)
      : null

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
      )
      const lineSeconds = lineUnits.reduce((sum, u) => sum + u.durationSeconds, 0)

      const cycleTimeSeconds = line.cycleTimeSeconds ?? null
      return {
        lineId: line.id,
        partNumber: line.partNumber,
        plannedQtyPcs: lineS1Pcs + lineS2Pcs,
        totalMinutes: lineSeconds / 60,
        cycleTimeSeconds,
        masterDataStatus: (cycleTimeSeconds ? 'OK' : 'MASTER_DATA_MISSING') as 'OK' | 'MASTER_DATA_MISSING',
        s1Pcs: lineS1Pcs,
        s2Pcs: lineS2Pcs,
        backlogPcs: lineBacklogPcs,
      }
    })

    // Collect master data issues
    const masterDataIssues: string[] = []
    for (const line of planLines) {
      if (!line.cycleTimeSeconds) {
        masterDataIssues.push(`CYCLE_TIME_MISSING:${line.partNumber}`)
      }
    }

    // Determine allocation status
    let allocationStatus: DailyAllocation['allocationStatus'] = 'OK'
    if (masterDataIssues.length > 0) {
      allocationStatus = 'MASTER_DATA_MISSING'
    } else if (isOverload) {
      allocationStatus = 'OVERLOAD'
    } else if (shiftResult.forcedOvertime) {
      allocationStatus = 'KANBAN_FORCED_OVERTIME'
    }

    const allWarnings = [...shiftResult.warnings, ...levelingWarnings]

    dailyAllocations.push({
      collectDate,
      productionDate,
      totalMinutes,
      overloadMinutes: isOverload ? Math.max(0, totalMinutes - capMinutes) : 0,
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
      (sum, d) => sum + d.backlogUnits.reduce((s, u) => s + u.pcs, 0),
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
