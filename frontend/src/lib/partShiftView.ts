import type { DailyAllocation, KanbanUnitView, WeeklyPlanCalculateResponse } from '../types'

type PlanLines = WeeklyPlanCalculateResponse['plan']['lines']

export interface ShiftAllocationRow {
  key: string
  productionDate: string
  collectDate: string
  partNumber: string
  lineName: string | null
  masterDataStatus: string | null
  cycleTimeSeconds: number | null
  shift: 1 | 2
  pcs: number
  unitCount: number
  partialCount: number
  totalMinutes: number
  normalMinutes: number
  overtimeMinutes: number
}

export interface BacklogRow {
  key: string
  productionDate: string
  collectDate: string
  partNumber: string
  lineName: string | null
  cycleTimeSeconds: number | null
  pcs: number
  unitCount: number
  partialCount: number
  totalMinutes: number
}

function planLine(planLines: PlanLines, partNumber: string) {
  return planLines.find((line) => line.partNumber === partNumber) ?? null
}

// Shift rows come from partShiftAllocations; unit counts come from the
// s1Units/s2Units arrays. Nothing is re-derived from demand or capacity.
export function shiftRows(allocation: DailyAllocation, planLines: PlanLines): ShiftAllocationRow[] {
  const rows: ShiftAllocationRow[] = []
  for (const shift of [1, 2] as const) {
    const units: KanbanUnitView[] = shift === 1 ? allocation.s1Units : allocation.s2Units
    for (const entry of allocation.partShiftAllocations.filter((item) => item.shift === shift)) {
      const partUnits = units.filter((unit) => unit.partNumber === entry.partNumber)
      if (entry.totalPcs <= 0 && partUnits.length === 0) continue
      const line = planLine(planLines, entry.partNumber)
      const calculatedLine = allocation.lines.find((item) => item.partNumber === entry.partNumber)
      rows.push({
        key: `${allocation.productionDate}-${entry.partNumber}-s${shift}`,
        productionDate: allocation.productionDate,
        collectDate: allocation.collectDate,
        partNumber: entry.partNumber,
        lineName: line?.line ?? null,
        masterDataStatus: line?.masterDataStatus ?? null,
        cycleTimeSeconds: calculatedLine?.cycleTimeSeconds ?? null,
        shift,
        pcs: entry.totalPcs,
        unitCount: partUnits.length,
        partialCount: partUnits.filter((unit) => unit.isPartial).length,
        totalMinutes: entry.totalMinutes,
        normalMinutes: entry.normalMinutes,
        overtimeMinutes: entry.overtimeMinutes,
      })
    }
  }
  return rows.sort((a, b) => (a.partNumber === b.partNumber ? a.shift - b.shift : a.partNumber < b.partNumber ? -1 : 1))
}

// Backlog units are shown on their own; they are not a shift allocation.
export function backlogRows(allocation: DailyAllocation, planLines: PlanLines): BacklogRow[] {
  const byPart = new Map<string, KanbanUnitView[]>()
  for (const unit of allocation.backlogUnits) {
    const list = byPart.get(unit.partNumber) ?? []
    list.push(unit)
    byPart.set(unit.partNumber, list)
  }
  return [...byPart.entries()]
    .map(([partNumber, units]) => {
      const line = planLine(planLines, partNumber)
      const calculatedLine = allocation.lines.find((item) => item.partNumber === partNumber)
      return {
        key: `${allocation.productionDate}-${partNumber}-backlog`,
        productionDate: allocation.productionDate,
        collectDate: allocation.collectDate,
        partNumber,
        lineName: line?.line ?? null,
        cycleTimeSeconds: calculatedLine?.cycleTimeSeconds ?? null,
        pcs: units.reduce((sum, unit) => sum + unit.pcs, 0),
        unitCount: units.length,
        partialCount: units.filter((unit) => unit.isPartial).length,
        totalMinutes: units.reduce((sum, unit) => sum + unit.durationMinutes, 0),
      }
    })
    .sort((a, b) => (a.partNumber < b.partNumber ? -1 : 1))
}

export function partShiftTotals(allocations: DailyAllocation[]) {
  let s1Pcs = 0
  let s2Pcs = 0
  let backlogPcs = 0
  let partialUnits = 0
  for (const allocation of allocations) {
    for (const entry of allocation.partShiftAllocations) {
      if (entry.shift === 1) s1Pcs += entry.totalPcs
      else s2Pcs += entry.totalPcs
    }
    for (const unit of allocation.backlogUnits) {
      backlogPcs += unit.pcs
      if (unit.isPartial) partialUnits += 1
    }
    for (const unit of allocation.s1Units.concat(allocation.s2Units)) {
      if (unit.isPartial) partialUnits += 1
    }
  }
  return { s1Pcs, s2Pcs, backlogPcs, partialUnits }
}
