// Display join for the "Data Tersimpan" tab. Reads the Stage 4 allocation
// fields persisted on WeeklyProductionPlanDay by persistProductionAllocation.
// No recalculation: per-shift pcs are never re-derived here because the
// backend only persists per-shift minutes.
import type { WeeklyPlanDay, WeeklyPlanLine } from '../types'

export interface SavedDayRow {
  key: string
  lineId: string
  partNumber: string
  lineName: string
  collectDate: string
  productionDate: string | null
  targetShift: number | null
  plannedQtyPcs: number | null
  allocationStatus: string | null
  s1TotalMinutes: number | null
  s2TotalMinutes: number | null
  overloadMinutes: number | null
  backlogPcs: number | null
  updatedAt: string
}

export interface SavedPlanTotals {
  savedDayCount: number
  plannedPcs: number
  backlogPcs: number
  overloadMinutes: number
}

export function isPersistedDay(day: WeeklyPlanDay): boolean {
  return day.allocationStatus !== null
}

function shiftTotalMinutes(
  normal: number | null,
  overtime: number | null,
): number | null {
  if (normal === null && overtime === null) return null
  return (normal ?? 0) + (overtime ?? 0)
}

export function savedDayRows(lines: WeeklyPlanLine[]): SavedDayRow[] {
  const rows: SavedDayRow[] = []
  for (const line of lines) {
    for (const day of line.days) {
      if (!isPersistedDay(day)) continue
      rows.push({
        key: day.id,
        lineId: line.id,
        partNumber: line.partNumber,
        lineName: line.line,
        collectDate: day.collectDate.slice(0, 10),
        productionDate: day.productionDate ? day.productionDate.slice(0, 10) : null,
        targetShift: day.targetShift,
        plannedQtyPcs: day.plannedQtyPcs,
        allocationStatus: day.allocationStatus,
        s1TotalMinutes: shiftTotalMinutes(day.s1NormalMinutes, day.s1OvertimeMinutes),
        s2TotalMinutes: shiftTotalMinutes(day.s2NormalMinutes, day.s2OvertimeMinutes),
        overloadMinutes: day.overloadMinutes,
        backlogPcs: day.backlogPcs,
        updatedAt: day.updatedAt,
      })
    }
  }
  return rows.sort(
    (a, b) =>
      a.collectDate.localeCompare(b.collectDate) ||
      a.partNumber.localeCompare(b.partNumber),
  )
}

export function savedPlanTotals(rows: SavedDayRow[]): SavedPlanTotals {
  const totals: SavedPlanTotals = {
    savedDayCount: rows.length,
    plannedPcs: 0,
    backlogPcs: 0,
    overloadMinutes: 0,
  }
  for (const row of rows) {
    totals.plannedPcs += row.plannedQtyPcs ?? 0
    totals.backlogPcs += row.backlogPcs ?? 0
    totals.overloadMinutes += row.overloadMinutes ?? 0
  }
  return totals
}
