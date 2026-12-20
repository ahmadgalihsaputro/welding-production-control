import type { DailyAllocation, WeeklyPlanCalculateResponse } from '../types'

type PlanLines = WeeklyPlanCalculateResponse['plan']['lines']

// Display-only join: daily demand lives on the plan day, not on the
// allocation line. Never derive allocation numbers here.
export function planDayDemand(planLines: PlanLines, lineId: string, collectDate: string): number {
  const dayFilter = collectDate.slice(0, 10)
  return (
    planLines
      .find((line) => line.id === lineId)
      ?.days.find((day) => day.collectDate.slice(0, 10) === dayFilter)?.customerCollectQty ?? 0
  )
}

export interface DailyGroupTotals {
  demandPcs: number
  plannedPcs: number
  s1Pcs: number
  s2Pcs: number
  backlogPcs: number
  // Overproduction explanation:
  // plannedPcs + backlogPcs may exceed demandPcs due to packaging rounding.
  // Excess = overproduction (finished stock), not backlog.
  // Shortfall is topped up to Shift 1 on last workday so planned >= demand.
}

export function dailyGroupTotals(allocation: DailyAllocation, planLines: PlanLines): DailyGroupTotals {
  let demandPcs = 0
  let plannedPcs = 0
  let s1Pcs = 0
  let s2Pcs = 0
  let backlogPcs = 0
  for (const line of allocation.lines) {
    demandPcs += planDayDemand(planLines, line.lineId, allocation.collectDate)
    plannedPcs += line.plannedQtyPcs
    s1Pcs += line.s1Pcs
    s2Pcs += line.s2Pcs
    backlogPcs += line.backlogPcs
  }
  return {
    demandPcs,
    plannedPcs,
    s1Pcs,
    s2Pcs,
    backlogPcs,
  }
}