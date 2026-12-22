import type { DailyAllocation, KanbanUnitView, WeeklyPlanCalculateResponse, WeeklyPlanLine } from '../types'
import { savedDayRows } from './savedPlanView'

type PlanLines = WeeklyPlanCalculateResponse['plan']['lines']
type Shift = 1 | 2

export interface ShiftPartRow {
  partNumber: string
  pcs: number
  unitCount: number
  totalMinutes: number | null
}

export interface ShiftLineGroup {
  lineName: string
  rows: ShiftPartRow[]
  totalMinutes: number | null
}

export interface WeeklyShiftView {
  source: 'preview' | 'saved' | 'none'
  dates: string[]
  nonWorkingDates: string[]
  groupsByShift: Record<Shift, Record<string, ShiftLineGroup[]>>
}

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

function dateOnly(value: string): string {
  return value.slice(0, 10)
}

function emptyGroups(dates: string[]): WeeklyShiftView['groupsByShift'] {
  return {
    1: Object.fromEntries(dates.map((date) => [date, []])),
    2: Object.fromEntries(dates.map((date) => [date, []])),
  }
}

export function buildWeeklyShiftView(
  lines: WeeklyPlanLine[],
  preview: WeeklyPlanCalculateResponse | null,
): WeeklyShiftView {
  const activeLines = lines.filter((line) => line.active !== false)
  const plannedDates = [...new Set(activeLines.flatMap((line) =>
    line.days.filter((day) => day.active !== false).map((day) => dateOnly(day.collectDate))))].sort()
  const planByPart = new Map(activeLines.map((line) => [line.partNumber, line]))

  if (preview) {
    const plannedDateSet = new Set(plannedDates)
    const allocations = preview.dailyAllocations.filter((allocation) =>
      plannedDateSet.has(dateOnly(allocation.collectDate)))
    const allocatedCollectDates = new Set(allocations.map((allocation) => dateOnly(allocation.collectDate)))
    const dates = [...new Set([
      ...allocations.map((allocation) => dateOnly(allocation.productionDate)),
      ...plannedDates.filter((date) => !allocatedCollectDates.has(date)),
    ])].sort()
    const groupsByShift = emptyGroups(dates)
    const nonWorkingDates = new Set<string>()
    const groupMaps = new Map<string, Map<Shift, Map<string, {
      rows: Map<string, ShiftPartRow>
      totalMinutes: number
      hasUnknownMinutes: boolean
    }>>>()

    for (const allocation of allocations) {
      const date = dateOnly(allocation.productionDate)
      if (allocation.warnings.some((warning) => warning.startsWith('NON_WORKING_DAY:'))) {
        nonWorkingDates.add(date)
      }

      for (const shift of [1, 2] as const) {
        const unitCounts = new Map<string, number>()
        const units: KanbanUnitView[] = shift === 1 ? allocation.s1Units : allocation.s2Units
        for (const unit of units) unitCounts.set(unit.partNumber, (unitCounts.get(unit.partNumber) ?? 0) + 1)

        const entries = new Map<string, { pcs: number; totalMinutes: number }>()
        for (const entry of allocation.partShiftAllocations) {
          if (entry.shift !== shift) continue
          const current = entries.get(entry.partNumber) ?? { pcs: 0, totalMinutes: 0 }
          current.pcs += entry.totalPcs
          current.totalMinutes += entry.totalMinutes
          entries.set(entry.partNumber, current)
        }

        const partNumbers = new Set([...entries.keys(), ...unitCounts.keys()])
        for (const partNumber of partNumbers) {
          const entry = entries.get(partNumber)
          const unitCount = unitCounts.get(partNumber) ?? 0
          if ((!entry || entry.pcs <= 0) && unitCount === 0) continue

          const lineName = planByPart.get(partNumber)?.line ?? '—'
          let shifts = groupMaps.get(date)
          if (!shifts) {
            shifts = new Map()
            groupMaps.set(date, shifts)
          }
          let lineGroups = shifts.get(shift)
          if (!lineGroups) {
            lineGroups = new Map()
            shifts.set(shift, lineGroups)
          }
          let group = lineGroups.get(lineName)
          if (!group) {
            group = { rows: new Map(), totalMinutes: 0, hasUnknownMinutes: false }
            lineGroups.set(lineName, group)
          }

          const row = group.rows.get(partNumber)
          const totalMinutes = entry?.totalMinutes ?? null
          if (row) {
            row.pcs += entry?.pcs ?? 0
            row.unitCount += unitCount
            if (row.totalMinutes === null || totalMinutes === null) row.totalMinutes = null
            else row.totalMinutes += totalMinutes
          } else {
            group.rows.set(partNumber, {
              partNumber,
              pcs: entry?.pcs ?? 0,
              unitCount,
              totalMinutes,
            })
          }
          if (totalMinutes === null) group.hasUnknownMinutes = true
          else group.totalMinutes += totalMinutes
        }
      }
    }

    for (const [date, shifts] of groupMaps) {
      for (const [shift, lineGroups] of shifts) {
        groupsByShift[shift][date] = [...lineGroups.entries()]
          .map(([lineName, group]) => ({
            lineName,
            rows: [...group.rows.values()].sort((a, b) => a.partNumber.localeCompare(b.partNumber)),
            totalMinutes: group.hasUnknownMinutes ? null : group.totalMinutes,
          }))
          .sort((a, b) => a.lineName.localeCompare(b.lineName))
      }
    }

    return {
      source: 'preview',
      dates,
      nonWorkingDates: [...nonWorkingDates].sort(),
      groupsByShift,
    }
  }

  const savedRows = savedDayRows(activeLines)
  const savedCollectDates = new Set(savedRows.map((row) => row.collectDate))
  const dates = [...new Set([
    ...savedRows.map((row) => row.productionDate ?? row.collectDate),
    ...plannedDates.filter((date) => !savedCollectDates.has(date)),
  ])].sort()
  const groupsByShift = emptyGroups(dates)
  const savedGroups = new Map<string, Map<Shift, Map<string, {
    lineName: string
    rows: Map<string, ShiftPartRow>
    totalMinutes: number
    hasUnknownMinutes: boolean
  }>>>()

  for (const row of savedRows) {
    const date = row.productionDate ?? row.collectDate
    for (const shift of [1, 2] as const) {
      const pcs = shift === 1 ? row.s1Pcs : row.s2Pcs
      const unitCount = shift === 1 ? row.s1UnitCount : row.s2UnitCount
      if (pcs === null || unitCount === null || (pcs <= 0 && unitCount === 0)) continue

      let shifts = savedGroups.get(date)
      if (!shifts) {
        shifts = new Map()
        savedGroups.set(date, shifts)
      }
      let lineGroups = shifts.get(shift)
      if (!lineGroups) {
        lineGroups = new Map()
        shifts.set(shift, lineGroups)
      }
      let group = lineGroups.get(row.lineName)
      if (!group) {
        group = { lineName: row.lineName, rows: new Map(), totalMinutes: 0, hasUnknownMinutes: false }
        lineGroups.set(row.lineName, group)
      }
      const totalMinutes = shift === 1 ? row.s1TotalMinutes : row.s2TotalMinutes
      const existing = group.rows.get(row.partNumber)
      if (existing) {
        existing.pcs += pcs
        existing.unitCount += unitCount
        if (existing.totalMinutes === null || totalMinutes === null) existing.totalMinutes = null
        else existing.totalMinutes += totalMinutes
      } else {
        group.rows.set(row.partNumber, {
          partNumber: row.partNumber,
          pcs,
          unitCount,
          totalMinutes,
        })
      }
      if (totalMinutes === null) group.hasUnknownMinutes = true
      else group.totalMinutes += totalMinutes
    }
  }

  for (const [date, shifts] of savedGroups) {
    for (const [shift, lineGroups] of shifts) {
      groupsByShift[shift][date] = [...lineGroups.values()]
          .map((group) => ({
            lineName: group.lineName,
            rows: [...group.rows.values()].sort((a, b) => a.partNumber.localeCompare(b.partNumber)),
            totalMinutes: group.hasUnknownMinutes ? null : group.totalMinutes,
          }))
        .sort((a, b) => a.lineName.localeCompare(b.lineName))
    }
  }

  return {
    source: savedRows.length > 0 ? 'saved' : 'none',
    dates,
    nonWorkingDates: [],
    groupsByShift,
  }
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
  const unitsByPart = new Map<string, KanbanUnitView[]>()
  for (const unit of allocation.backlogUnits) {
    const list = unitsByPart.get(unit.partNumber) ?? []
    list.push(unit)
    unitsByPart.set(unit.partNumber, list)
  }
  return allocation.lines
    .filter((calculatedLine) => calculatedLine.backlogPcs > 0)
    .map((calculatedLine) => {
      const units = unitsByPart.get(calculatedLine.partNumber) ?? []
      const line = planLine(planLines, calculatedLine.partNumber)
      return {
        key: `${allocation.productionDate}-${calculatedLine.partNumber}-backlog`,
        productionDate: allocation.productionDate,
        collectDate: allocation.collectDate,
        partNumber: calculatedLine.partNumber,
        lineName: line?.line ?? null,
        cycleTimeSeconds: calculatedLine?.cycleTimeSeconds ?? null,
        pcs: calculatedLine.backlogPcs,
        unitCount: units.length,
        partialCount: units.filter((unit) => unit.isPartial).length,
        totalMinutes: units.reduce((sum, unit) => sum + unit.durationMinutes, 0),
      }
    })
    .sort((a, b) => (a.partNumber < b.partNumber ? -1 : a.partNumber > b.partNumber ? 1 : 0))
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
    backlogPcs += allocation.lines.reduce((sum, line) => sum + line.backlogPcs, 0)
    for (const unit of allocation.backlogUnits) if (unit.isPartial) partialUnits += 1
    for (const unit of allocation.s1Units.concat(allocation.s2Units)) {
      if (unit.isPartial) partialUnits += 1
    }
  }
  return { s1Pcs, s2Pcs, backlogPcs, partialUnits }
}
