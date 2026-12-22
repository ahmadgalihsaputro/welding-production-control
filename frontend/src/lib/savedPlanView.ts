// Display join for the "Data Tersimpan" tab. Reads the Stage 4 allocation
// fields persisted on WeeklyProductionPlanDay by persistProductionAllocation.
// No recalculation: shift pcs and units come only from persisted snapshot.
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
  roundedTargetPcs: number | null
  roundingPcs: number | null
  s1Pcs: number | null
  s2Pcs: number | null
  s1UnitCount: number | null
  s2UnitCount: number | null
  partialUnits: number | null
  allocationStatus: string | null
  s1TotalMinutes: number | null
  s2TotalMinutes: number | null
  s1DailyTotalMinutes: number | null
  s2DailyTotalMinutes: number | null
  overloadMinutes: number | null
  backlogPcs: number | null
  updatedAt: string
}

export interface SavedPlanDayTotal {
  collectDate: string
  productionDate: string | null
  s1TotalMinutes: number | null
  s2TotalMinutes: number | null
  overloadMinutes: number | null
}

export interface SavedPlanTotals {
  savedDayCount: number
  plannedPcs: number
  backlogPcs: number
  overloadMinutes: number
}

export function activeWeeklyPlanLines(lines: readonly WeeklyPlanLine[]): WeeklyPlanLine[] {
  return lines.filter((line) => line.active !== false)
}

export function activeWeeklyPlanDays(days: readonly WeeklyPlanDay[]): WeeklyPlanDay[] {
  return days.filter((day) => day.active !== false)
}

export function activeWeeklyPlanLineDemand(line: WeeklyPlanLine): number {
  return line.days.length > 0
    ? activeWeeklyPlanDays(line.days).reduce((sum, day) => sum + day.customerCollectQty, 0)
    : line.customerCollectQty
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

function savedShiftPcs(day: WeeklyPlanDay, line: WeeklyPlanLine) {
  const snapshot = day.allocationSnapshot
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null
  const data = snapshot as Record<string, unknown>
  const version2 = data.version === 2
  if ((data.version !== 1 && !version2) || data.planId !== line.planId || data.dayId !== day.id ||
      data.lineId !== line.id || data.partNumber !== line.partNumber ||
      data.line !== line.line || data.model !== line.model ||
      data.collectDate !== day.collectDate.slice(0, 10) ||
      data.productionDate !== day.productionDate?.slice(0, 10) ||
      !Number.isSafeInteger(data.s1Pcs) || !Number.isSafeInteger(data.s2Pcs) ||
      !Number.isSafeInteger(data.qtyPerKanban) || (data.qtyPerKanban as number) <= 0 ||
      typeof data.allowPartialBoxes !== 'boolean' || !Array.isArray(data.units)) return null
  const units = data.units as unknown[]
  const sequences = new Set<number>()
  const checkedUnits: {
    shift: number
    sequence: number
    pcs: number
    isPartial: boolean
    durationSeconds?: number
  }[] = []
  for (const unit of units) {
    if (!unit || typeof unit !== 'object') return null
    const entry = unit as {
      shift: number
      sequence: number
      pcs: number
      isPartial: boolean
      durationSeconds?: number
    }
    if (![1, 2].includes(entry.shift) || !Number.isSafeInteger(entry.sequence) ||
        entry.sequence < 0 || sequences.has(entry.sequence) ||
        !Number.isSafeInteger(entry.pcs) || entry.pcs <= 0 ||
        typeof entry.isPartial !== 'boolean' ||
        (version2 && (!Number.isFinite(entry.durationSeconds) || entry.durationSeconds! < 0))) return null
    if (entry.isPartial
      ? data.allowPartialBoxes !== true || entry.pcs >= (data.qtyPerKanban as number)
      : entry.pcs !== data.qtyPerKanban) return null
    sequences.add(entry.sequence)
    checkedUnits.push(entry)
  }
  const s1 = checkedUnits.filter((unit) => unit.shift === 1).reduce((sum, unit) => sum + unit.pcs, 0)
  const s2 = checkedUnits.filter((unit) => unit.shift === 2).reduce((sum, unit) => sum + unit.pcs, 0)
  if (s1 !== data.s1Pcs || s2 !== data.s2Pcs || s1 + s2 !== day.plannedQtyPcs) return null
  const roundedTargetPcs = version2 ? data.roundedTargetPcs as number | null : null
  const roundingPcs = version2 ? data.roundingPcs as number | null : null
  if (version2 && (
    (roundedTargetPcs === null) !== (roundingPcs === null) ||
    (roundedTargetPcs !== null && (
      !Number.isSafeInteger(roundedTargetPcs) ||
      !Number.isSafeInteger(roundingPcs) ||
      roundedTargetPcs < day.customerCollectQty ||
      roundingPcs !== roundedTargetPcs - day.customerCollectQty
    ))
  )) return null
  return {
    lineName: line.line,
    roundedTargetPcs,
    roundingPcs,
    s1Pcs: s1,
    s2Pcs: s2,
    s1UnitCount: checkedUnits.filter((unit) => unit.shift === 1).length,
    s2UnitCount: checkedUnits.filter((unit) => unit.shift === 2).length,
    partialUnits: checkedUnits.filter((unit) => unit.isPartial).length,
    s1TotalMinutes: version2
      ? checkedUnits.filter((unit) => unit.shift === 1).reduce((sum, unit) => sum + unit.durationSeconds!, 0) / 60
      : null,
    s2TotalMinutes: version2
      ? checkedUnits.filter((unit) => unit.shift === 2).reduce((sum, unit) => sum + unit.durationSeconds!, 0) / 60
      : null,
  }
}

export function savedDayRows(lines: WeeklyPlanLine[]): SavedDayRow[] {
  const rows: SavedDayRow[] = []
  for (const line of activeWeeklyPlanLines(lines)) {
    for (const day of activeWeeklyPlanDays(line.days)) {
      if (!isPersistedDay(day)) continue
      const snapshot = savedShiftPcs(day, line)
      rows.push({
        key: day.id,
        lineId: line.id,
        partNumber: line.partNumber,
        lineName: snapshot?.lineName ?? line.line,
        collectDate: day.collectDate.slice(0, 10),
        productionDate: day.productionDate ? day.productionDate.slice(0, 10) : null,
        targetShift: day.targetShift,
        plannedQtyPcs: day.plannedQtyPcs,
        roundedTargetPcs: snapshot?.roundedTargetPcs ?? null,
        roundingPcs: snapshot?.roundingPcs ?? null,
        s1Pcs: snapshot?.s1Pcs ?? null,
        s2Pcs: snapshot?.s2Pcs ?? null,
        s1UnitCount: snapshot?.s1UnitCount ?? null,
        s2UnitCount: snapshot?.s2UnitCount ?? null,
        partialUnits: snapshot?.partialUnits ?? null,
        allocationStatus: day.allocationStatus,
        s1TotalMinutes: snapshot?.s1TotalMinutes ?? null,
        s2TotalMinutes: snapshot?.s2TotalMinutes ?? null,
        // These persisted totals repeat on every PN row for the collect date.
        s1DailyTotalMinutes: shiftTotalMinutes(day.s1NormalMinutes, day.s1OvertimeMinutes),
        s2DailyTotalMinutes: shiftTotalMinutes(day.s2NormalMinutes, day.s2OvertimeMinutes),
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

export function savedPlanDayTotals(rows: SavedDayRow[]): SavedPlanDayTotal[] {
  const totalsByDate = new Map<string, SavedPlanDayTotal>()
  for (const row of rows) {
    if (totalsByDate.has(row.collectDate)) continue
    totalsByDate.set(row.collectDate, {
      collectDate: row.collectDate,
      productionDate: row.productionDate,
      s1TotalMinutes: row.s1DailyTotalMinutes,
      s2TotalMinutes: row.s2DailyTotalMinutes,
      overloadMinutes: row.overloadMinutes,
    })
  }
  return [...totalsByDate.values()]
}

export function savedPlanTotals(rows: SavedDayRow[]): SavedPlanTotals {
  const dailyTotals = savedPlanDayTotals(rows)
  const totals: SavedPlanTotals = {
    savedDayCount: dailyTotals.length,
    plannedPcs: 0,
    backlogPcs: 0,
    overloadMinutes: dailyTotals.reduce((sum, day) => sum + (day.overloadMinutes ?? 0), 0),
  }
  for (const row of rows) {
    totals.plannedPcs += row.plannedQtyPcs ?? 0
    totals.backlogPcs += row.backlogPcs ?? 0
  }
  return totals
}
