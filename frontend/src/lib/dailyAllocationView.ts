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
  invariantPlanned: boolean
  invariantDaily: boolean
}

export function dailyGroupTotals(allocation: DailyAllocation, planLines: PlanLines): DailyGroupTotals {
  let demandPcs = 0
  let plannedPcs = 0
  let s1Pcs = 0
  let s2Pcs = 0
  let backlogPcs = 0
  let invariantPlanned = true
  for (const line of allocation.lines) {
    demandPcs += planDayDemand(planLines, line.lineId, allocation.collectDate)
    plannedPcs += line.plannedQtyPcs
    s1Pcs += line.s1Pcs
    s2Pcs += line.s2Pcs
    backlogPcs += line.backlogPcs
    if (line.plannedQtyPcs !== line.s1Pcs + line.s2Pcs) invariantPlanned = false
  }
  return {
    demandPcs,
    plannedPcs,
    s1Pcs,
    s2Pcs,
    backlogPcs,
    invariantPlanned,
    invariantDaily: plannedPcs + backlogPcs === demandPcs,
  }
}
