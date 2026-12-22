/**
 * Kanban Allocation Engine — Stage 4
 * 
 * Implements Stage 1 Revisi 3 sections 8, 10, 11, 12:
 * - Kanban unit building (full + partial)
 * - Subset-sum DP shift balancing
 * - Overload DP backlog selection (pcs-minimum)
 * - Load leveling between days
 * - Non-working day and inactive shift handling
 */

import {
  SHIFT_CAPACITY_S1,
  SHIFT_CAPACITY_S2,
  calculateShiftBalance,
  calculateSpares,
  ShiftCapacity,
  DEFAULT_SHIFT_CAPACITY,
} from './productionPlanningCore.js'
import { isWorkingDate, type ProductionCalendar } from '../../shared/productionCalendar.js'

const MAX_DP_UNITS = 200
const MAX_DP_SECONDS = 100000 // ~27 hours, safety boundary for laptop plant

export interface KanbanUnit {
  partNumber: string
  sequence: number
  pcs: number
  durationSeconds: number
  durationMinutes: number
  deadline: string | null
  isPartial: boolean
}

export interface ShiftAllocation {
  shift: 1 | 2
  units: KanbanUnit[]
  totalSeconds: number
  totalMinutes: number
  normalMinutes: number
  overtimeMinutes: number
  normalSpareMinutes: number
  overtimeSpareMinutes: number
  totalSpareMinutes: number
}

export interface DayAllocationDetail {
  productionDate: string
  collectDate: string
  totalUnits: KanbanUnit[]
  s1Units: KanbanUnit[]
  s2Units: KanbanUnit[]
  backlogUnits: KanbanUnit[]
  s1Allocation: ShiftAllocation | null
  s2Allocation: ShiftAllocation | null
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
}

export interface ActiveShiftConfig {
  s1Active: boolean
  s2Active: boolean
}

/**
 * Build kanban units from part demand.
 * 
 * For each line/day:
 * - fullKanban = floor(customerCollectQty / qtyPerKanban)
 * - remainderPcs = customerCollectQty % qtyPerKanban
 * - Each full kanban: pcs = qtyPerKanban, duration = pcs × cycleTimeSeconds
 * - Partial kanban (if remainder > 0): pcs = remainderPcs, duration = remainder × cycleTimeSeconds
 * 
 * Returns null for master data issues (cycleTime missing).
 */
export function buildKanbanUnits({
  partNumber,
  customerCollectQty,
  qtyPerKanban,
  cycleTimeSeconds,
  deadline,
  allowPartial = false,
}: {
  partNumber: string
  customerCollectQty: number
  qtyPerKanban: number | null
  cycleTimeSeconds: number | null
  deadline: string | null
  allowPartial?: boolean
}): {
  units: KanbanUnit[]
  unallocatedPcs: number
  masterDataIssues: string[]
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
} {
  const issues: string[] = []

  if (
    typeof cycleTimeSeconds !== 'number' ||
    !Number.isFinite(cycleTimeSeconds) ||
    cycleTimeSeconds <= 0
  ) {
    issues.push('CYCLE_TIME_MISSING')
    return {
      units: [],
      unallocatedPcs: customerCollectQty,
      masterDataIssues: issues,
      masterDataStatus: 'MASTER_DATA_MISSING',
    }
  }

  if (typeof qtyPerKanban !== 'number' || !Number.isInteger(qtyPerKanban) || qtyPerKanban < 1) {
    issues.push('PACKAGING_MISSING')
    return {
      units: [],
      unallocatedPcs: customerCollectQty,
      masterDataIssues: issues,
      masterDataStatus: 'MASTER_DATA_MISSING',
    }
  }

  const boxSize = qtyPerKanban
  const units: KanbanUnit[] = []
  const fullKanban = Math.floor(customerCollectQty / boxSize)
  const remainderPcs = allowPartial ? customerCollectQty % boxSize : 0

  for (let seq = 0; seq < fullKanban; seq++) {
    const durationSeconds = boxSize * cycleTimeSeconds
    units.push({
      partNumber,
      sequence: seq,
      pcs: boxSize,
      durationSeconds,
      durationMinutes: durationSeconds / 60,
      deadline,
      isPartial: false,
    })
  }

  if (remainderPcs > 0) {
    const durationSeconds = remainderPcs * cycleTimeSeconds
    units.push({
      partNumber,
      sequence: fullKanban,
      pcs: remainderPcs,
      durationSeconds,
      durationMinutes: durationSeconds / 60,
      deadline,
      isPartial: true,
    })
  }

  return {
    units,
    unallocatedPcs: customerCollectQty - units.reduce((sum, unit) => sum + unit.pcs, 0),
    masterDataIssues: issues,
    masterDataStatus: 'OK',
  }
}

/**
 * Sort units per Stage 1 §10.2 step 3:
 * deadline ascending, duration descending, partNumber ascending.
 */
function sortUnitsForLeveling(units: KanbanUnit[]): KanbanUnit[] {
  return [...units].sort((a, b) => {
    if (a.deadline !== b.deadline) {
      if (a.deadline === null) return 1
      if (b.deadline === null) return -1
      if (a.deadline! < b.deadline!) return -1
      if (a.deadline! > b.deadline!) return 1
    }
    if (b.durationSeconds !== a.durationSeconds) {
      return b.durationSeconds - a.durationSeconds
    }
    if (a.partNumber !== b.partNumber) {
      return a.partNumber < b.partNumber ? -1 : 1
    }
    return a.sequence - b.sequence
  })
}

/**
 * Phase cost per Stage 1 §12.3 step 3.
 */
function phaseCost({
  s1Seconds,
  totalSeconds,
  phase,
  capS1Minutes,
  capS2Minutes,
}: {
  s1Seconds: number
  totalSeconds: number
  phase: 'normal' | 'overtime' | 'overload'
  capS1Minutes: number
  capS2Minutes: number
}): number {
  const s1Minutes = s1Seconds / 60
  const s2Minutes = (totalSeconds - s1Seconds) / 60

  if (phase === 'normal') {
    // |(normalS1 - s1) - (normalS2 - s2)| = balanced normal spare
    return Math.abs((capS1Minutes - s1Minutes) - (capS2Minutes - s2Minutes))
  }

  if (phase === 'overtime') {
    // Overtime spare balance: |(maxS1 - s1) - (maxS2 - s2)|
    return Math.abs((capS1Minutes - s1Minutes) - (capS2Minutes - s2Minutes))
  }

  return 0
}

/**
 * Subset-sum DP shift allocation per Stage 1 §12.3.
 * 
 * Finds subset of units for S1 such that:
 * - s1 <= capS1Seconds and total - s1 <= capS2Seconds
 * - Minimizes phase cost
 * - Tie-break per §12.6
 * 
 * Returns null if no feasible combination (KANBAN_FORCED_OVERTIME).
 */
function allocateKanbanToShiftsDP({
  units,
  targetS1Minutes,
  targetS2Minutes,
  capS1Minutes,
  capS2Minutes,
  phase,
  totalMinutes,
  capacity = DEFAULT_SHIFT_CAPACITY,
}: {
  units: KanbanUnit[]
  targetS1Minutes: number
  targetS2Minutes: number
  capS1Minutes: number
  capS2Minutes: number
  phase: 'normal' | 'overtime'
  totalMinutes: number
  capacity?: { s1: ShiftCapacity; s2: ShiftCapacity }
}): {
  s1Units: KanbanUnit[]
  s2Units: KanbanUnit[]
  s1Seconds: number
  s2Seconds: number
  cost: number
} | null {
  const capS1Seconds = capS1Minutes * 60
  const capS2Seconds = capS2Minutes * 60
  const totalSeconds = Math.round(totalMinutes * 60)

  // Quick feasibility check: total must fit in combined capacity
  if (totalSeconds > capS1Seconds + capS2Seconds) {
    return null
  }

  // DP: reachable[s] = true if S1 sum = s seconds achievable
  // Use offset array sized to capS1Seconds
  const size = capS1Seconds + 1
  const reachable: boolean[] = new Array(size).fill(false)
  const parent: Array<{ unitIndex: number; prevS: number } | null> = new Array(
    size
  ).fill(null)

  reachable[0] = true

  for (let i = 0; i < units.length; i++) {
    const dur = Math.round(units[i].durationSeconds)
    if (dur <= 0) continue
    for (let s = capS1Seconds; s >= dur; s--) {
      if (reachable[s - dur] && !reachable[s]) {
        reachable[s] = true
        parent[s] = { unitIndex: i, prevS: s - dur }
      }
    }
  }

  // Find best feasible s
  let bestS: number | null = null
  let bestCost: number | null = null
  let bestOvertime: number | null = null
  let bestS1Spare: number | null = null

  for (let s = 0; s <= capS1Seconds; s++) {
    if (!reachable[s]) continue
    const s2Seconds = totalSeconds - s
    if (s2Seconds > capS2Seconds) continue

    const cost = phaseCost({
      s1Seconds: s,
      totalSeconds,
      phase,
      capS1Minutes,
      capS2Minutes,
    })

    const s1Minutes = s / 60
    const s2Minutes = s2Seconds / 60
    const overtimeUsed = Math.max(0, s1Minutes - capacity.s1.normal) + Math.max(0, s2Minutes - capacity.s2.normal)
    const s1Spare = (capS1Minutes - s1Minutes) + Math.max(0, capacity.s1.overtime - Math.max(0, s1Minutes - capacity.s1.normal))

    const better =
      bestCost === null ||
      cost < bestCost ||
      (cost === bestCost && overtimeUsed < (bestOvertime ?? Infinity)) ||
      (cost === bestCost &&
        overtimeUsed === (bestOvertime ?? Infinity) &&
        s1Spare > (bestS1Spare ?? -Infinity))

    if (better) {
      bestS = s
      bestCost = cost
      bestOvertime = overtimeUsed
      bestS1Spare = s1Spare
    }
  }

  if (bestS === null) return null

  // Reconstruct S1 units from parent chain
  const s1UnitIndices = new Set<number>()
  let s = bestS!
  while (s > 0) {
    const p = parent[s]
    if (!p) break
    s1UnitIndices.add(p.unitIndex)
    s = p.prevS
  }

  const s1Units: KanbanUnit[] = []
  const s2Units: KanbanUnit[] = []
  for (let i = 0; i < units.length; i++) {
    if (s1UnitIndices.has(i)) {
      s1Units.push(units[i])
    } else {
      s2Units.push(units[i])
    }
  }

  const s1Seconds = s1Units.reduce((sum, u) => sum + u.durationSeconds, 0)
  const s2Seconds = s2Units.reduce((sum, u) => sum + u.durationSeconds, 0)

  return {
    s1Units,
    s2Units,
    s1Seconds,
    s2Seconds,
    cost: bestCost!,
  }
}

/**
 * Build shift allocation result from assigned units.
 */
function buildShiftAllocation(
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
 * Allocate kanban units to shifts for a single day.
 * 
 * Implements Stage 1 §11 (shift balancing) + §12 (kanban discrete allocation).
 * Returns per-shift unit assignments with full detail.
 */
export function allocateDayToShifts({
  units,
  totalMinutes,
  phase,
  activeShift,
  capacity = DEFAULT_SHIFT_CAPACITY,
}: {
  units: KanbanUnit[]
  totalMinutes: number
  phase: 'normal' | 'overtime' | 'overload'
  activeShift: ActiveShiftConfig
  capacity?: { s1: ShiftCapacity; s2: ShiftCapacity }
}): {
  s1Units: KanbanUnit[]
  s2Units: KanbanUnit[]
  s1Allocation: ShiftAllocation | null
  s2Allocation: ShiftAllocation | null
  forcedOvertime: boolean
  warnings: string[]
} {
  const warnings: string[] = []
  const forcedOvertime = false

  // Handle disabled shifts per A11.4
  if (!activeShift.s1Active && !activeShift.s2Active) {
    return {
      s1Units: [],
      s2Units: [],
      s1Allocation: null,
      s2Allocation: null,
      forcedOvertime: false,
      warnings: ['NO_ACTIVE_SHIFT: neither S1 nor S2 is active'],
    }
  }

  if (!activeShift.s1Active) {
    // Only S2 active: all to S2
    const s2Alloc = buildShiftAllocation(2, units, capacity)
    const overload = Math.max(0, totalMinutes - capacity.s2.max)
    if (overload > 0) {
      warnings.push(`OVERLOAD: S2 only, ${overload} minutes exceeds S2 max ${capacity.s2.max}`)
    }
    return {
      s1Units: [],
      s2Units: units,
      s1Allocation: null,
      s2Allocation: s2Alloc,
      forcedOvertime: s2Alloc.overtimeMinutes > 0,
      warnings,
    }
  }

  if (!activeShift.s2Active) {
    // Only S1 active: all to S1
    const s1Alloc = buildShiftAllocation(1, units, capacity)
    const overload = Math.max(0, totalMinutes - capacity.s1.max)
    if (overload > 0) {
      warnings.push(`OVERLOAD: S1 only, ${overload} minutes exceeds S1 max ${capacity.s1.max}`)
    }
    return {
      s1Units: units,
      s2Units: [],
      s1Allocation: s1Alloc,
      s2Allocation: null,
      forcedOvertime: s1Alloc.overtimeMinutes > 0,
      warnings,
    }
  }

  // Both shifts active
  const balance = calculateShiftBalance(totalMinutes, capacity)

  let capS1Minutes: number, capS2Minutes: number
  let dpPhase: 'normal' | 'overtime'

  if (phase === 'normal') {
    capS1Minutes = capacity.s1.normal
    capS2Minutes = capacity.s2.normal
    dpPhase = 'normal'
  } else {
    // Overtime or overload: both shifts at max capacity
    capS1Minutes = capacity.s1.max
    capS2Minutes = capacity.s2.max
    dpPhase = 'overtime'
  }

  const result = allocateKanbanToShiftsDP({
    units,
    targetS1Minutes: balance.normalMinutes, // from calculateShiftBalance
    targetS2Minutes: 0, // not used in DP cost directly
    capS1Minutes,
    capS2Minutes,
    phase: dpPhase,
    totalMinutes,
    capacity,
  })

  if (result === null) {
    // No feasible kanban combination: fall back to calculateShiftBalance
    // and mark KANBAN_FORCED_OVERTIME
    warnings.push('KANBAN_FORCED_OVERTIME: no feasible kanban combination for shift balance')
    const s1Alloc = buildShiftAllocation(1, units, capacity)
    const s2Alloc = buildShiftAllocation(2, [], capacity)
    return {
      s1Units: units,
      s2Units: [],
      s1Allocation: s1Alloc,
      s2Allocation: s2Alloc,
      forcedOvertime: true,
      warnings,
    }
  }

  const s1Alloc = buildShiftAllocation(1, result.s1Units, capacity)
  const s2Alloc = buildShiftAllocation(2, result.s2Units, capacity)

  return {
    s1Units: result.s1Units,
    s2Units: result.s2Units,
    s1Allocation: s1Alloc,
    s2Allocation: s2Alloc,
    forcedOvertime: false,
    warnings,
  }
}

/**
 * Overload DP backlog selection per Stage 1 §12.4.
 * 
 * Selects subset of units to defer to backlog such that:
 * - total duration of subset >= excess
 * - total pcs of subset is MINIMIZED
 * - no unit is split
 * 
 * Uses knapsack DP on duration with pcs as cost.
 */
export function selectBacklogDP({
  units,
  excessMinutes,
}: {
  units: KanbanUnit[]
  excessMinutes: number
}): {
  backlogUnits: KanbanUnit[]
  allocatedUnits: KanbanUnit[]
  backlogSeconds: number
  backlogPcs: number
} {
  const excessSeconds = Math.ceil(excessMinutes * 60)
  const totalSeconds = units.reduce((sum, u) => sum + u.durationSeconds, 0)

  if (excessSeconds <= 0) {
    return {
      backlogUnits: [],
      allocatedUnits: [...units],
      backlogSeconds: 0,
      backlogPcs: 0,
    }
  }

  if (totalSeconds <= excessSeconds) {
    // All units go to backlog
    return {
      backlogUnits: [...units],
      allocatedUnits: [],
      backlogSeconds: totalSeconds,
      backlogPcs: units.reduce((sum, u) => sum + u.pcs, 0),
    }
  }

  // Knapsack DP: dp[d] = minimum pcs to achieve duration d
  // We want min pcs such that duration >= excessSeconds
  const size = excessSeconds + 1
  const INF = Infinity
  const dp: number[] = new Array(size).fill(INF)
  const choice: Array<{ unitIndex: number; prevD: number } | null> = new Array(
    size
  ).fill(null)
  dp[0] = 0

  for (let i = 0; i < units.length; i++) {
    const dur = Math.min(Math.round(units[i].durationSeconds), excessSeconds)
    const pcs = units[i].pcs
    for (let d = size - 1; d >= dur; d--) {
      if (dp[d - dur] !== INF && dp[d - dur] + pcs < dp[d]) {
        dp[d] = dp[d - dur] + pcs
        choice[d] = { unitIndex: i, prevD: d - dur }
      }
    }
  }

  // Find best d >= excessSeconds with minimum pcs
  // Actually dp is capped at excessSeconds, so we look at dp[excessSeconds]
  // But we need duration >= excess, so any d where we achieved at least excess
  // Since we capped durations at excessSeconds, dp[excessSeconds] gives
  // min pcs to achieve >= excessSeconds (because we capped individual durations)
  
  let bestD = excessSeconds
  let bestPcs = dp[excessSeconds]

  if (bestPcs === INF) {
    // No combination achieves excess: backlog all (fallback)
    return {
      backlogUnits: [...units],
      allocatedUnits: [],
      backlogSeconds: totalSeconds,
      backlogPcs: units.reduce((sum, u) => sum + u.pcs, 0),
    }
  }

  // Reconstruct backlog units
  const backlogIndices = new Set<number>()
  let d = bestD
  while (d > 0) {
    const c = choice[d]
    if (!c) break
    backlogIndices.add(c.unitIndex)
    d = c.prevD
  }

  const backlogUnits: KanbanUnit[] = []
  const allocatedUnits: KanbanUnit[] = []
  for (let i = 0; i < units.length; i++) {
    if (backlogIndices.has(i)) {
      backlogUnits.push(units[i])
    } else {
      allocatedUnits.push(units[i])
    }
  }

  const backlogSeconds = backlogUnits.reduce((sum, u) => sum + u.durationSeconds, 0)
  const backlogPcs = backlogUnits.reduce((sum, u) => sum + u.pcs, 0)

  return {
    backlogUnits,
    allocatedUnits,
    backlogSeconds,
    backlogPcs,
  }
}

/**
 * Check if DP input size is within safety bounds.
 */
export function isDpInputSafe(units: KanbanUnit[]): boolean {
  const totalSeconds = units.reduce((sum, u) => sum + u.durationSeconds, 0)
  return units.length <= MAX_DP_UNITS && totalSeconds <= MAX_DP_SECONDS
}

/**
 * Load leveling between days per Stage 1 §10.2.
 * 
 * Places kanban units on feasible days with lowest load.
 * Local search moves units from heaviest to lightest day.
 * 
 * Returns { dayAllocations, warnings } where each day allocation
 * has units assigned and total minutes.
 */
export function loadLevelingDays({ unitsByDate, ...calendar }: {
  unitsByDate: Map<string, KanbanUnit[]>
} & ProductionCalendar): {
  dayAllocations: Map<string, { units: KanbanUnit[]; totalMinutes: number }>
  warnings: string[]
} {
  const warnings: string[] = []
  const sortedDates = Array.from(unitsByDate.keys()).sort()
  const workingDates = sortedDates.filter((date) => isWorkingDate(date, calendar))

  // Initialize day allocations
  const dayAllocations = new Map<
    string,
    { units: KanbanUnit[]; totalMinutes: number }
  >()
  for (const date of sortedDates) {
    dayAllocations.set(date, { units: [...unitsByDate.get(date)!], totalMinutes: 0 })
  }

  // Calculate total minutes per day
  for (const [date, alloc] of dayAllocations) {
    alloc.totalMinutes =
      alloc.units.reduce((sum, u) => sum + u.durationSeconds, 0) / 60
  }

  // Local search: move unit from heaviest to lightest day
  // Only if it reduces load imbalance and doesn't violate deadline
  let improved = true
  let iterations = 0
  const maxIterations = 100

  while (improved && iterations < maxIterations) {
    improved = false
    iterations++

    let maxDate: string | null = null
    let minDate: string | null = null
    let maxMinutes = -1
    let minMinutes = Infinity

    for (const date of workingDates) {
      const alloc = dayAllocations.get(date)!
      if (alloc.totalMinutes > maxMinutes) {
        maxMinutes = alloc.totalMinutes
        maxDate = date
      }
      if (alloc.totalMinutes < minMinutes) {
        minMinutes = alloc.totalMinutes
        minDate = date
      }
    }

    if (!maxDate || !minDate || maxDate === minDate) break
    if (maxMinutes - minMinutes <= 1) break // Within 1 minute, balanced

    // Try to move one unit from maxDate to minDate
    const maxAlloc = dayAllocations.get(maxDate)!
    const unitToMove = maxAlloc.units.find(
      (u) => u.deadline === null || u.deadline >= minDate
    )

    if (unitToMove) {
      const dur = unitToMove.durationSeconds / 60
      const newMax = maxMinutes - dur
      const newMin = minMinutes + dur
      if (Math.abs(newMax - newMin) < Math.abs(maxMinutes - minMinutes)) {
        maxAlloc.units = maxAlloc.units.filter((u) => u !== unitToMove)
        maxAlloc.totalMinutes = newMax
        const minAlloc = dayAllocations.get(minDate)!
        minAlloc.units.push(unitToMove)
        minAlloc.totalMinutes = newMin
        improved = true
      }
    }
  }

  // Check for LOAD_IMBALANCE warning
  const minutesValues = workingDates.map((date) => dayAllocations.get(date)!.totalMinutes)
  if (minutesValues.length > 1) {
    const maxM = Math.max(...minutesValues)
    const minM = Math.min(...minutesValues)
    const largestUnit = Math.max(
      ...Array.from(unitsByDate.values()).flat().map((u) => u.durationMinutes),
      0
    )
    if (maxM - minM > largestUnit) {
      warnings.push(
        `LOAD_IMBALANCE: daily load difference ${(maxM - minM).toFixed(1)} min exceeds largest kanban ${largestUnit.toFixed(1)} min`
      )
    }
  }

  return { dayAllocations, warnings }
}
