// Display join for the Approval & Release tabs. Visual-only; buttons stay disabled
// until backend endpoints exist and Stage 4 is operational.
import type { WeeklyPlanCalculateResponse } from '../types'
import { planDayDemand } from './dailyAllocationView'
import { formatNumber } from './utils'

// Aggregated overload info from daily allocations (preview state).
export interface OverloadInfo {
  daysWithOverload: number
  totalOverloadMinutes: number
  totalBacklogPcs: number
  allocationDetails: Array<{
    productionDate: string
    collectDate: string
    allocationStatus: string
    plannedQtyPcs: number
    backlogPcs: number
    overloadMinutes: number
  }>
}

// Aggregated release info from daily allocations (preview state).
export interface ReleaseInfo {
  totalAllocated: number
  totalBacklog: number
  totalDemand: number
  totalOverload: number
  allocatedDays: number
  overloadedDays: number
}

// Extract overload summary from calculate response.
// Only counts days with OVERLOAD status (not MASTER_DATA_MISSING).
export function getOverloadInfo(response: WeeklyPlanCalculateResponse): OverloadInfo {
  const overloadedDays = response.dailyAllocations.filter((a) => a.allocationStatus === 'OVERLOAD')
  const totalOverloadMinutes = overloadedDays.reduce((sum, a) => sum + (a.overloadMinutes ?? 0), 0)
  const totalBacklogPcs = overloadedDays.reduce((sum, a) => sum + (a.backlogUnits.reduce((s, u) => s + u.pcs, 0)), 0)

  const allocationDetails = overloadedDays.map((a) => {
    const planned = a.lines.reduce((sum, l) => sum + l.plannedQtyPcs, 0)
    const backlog = a.lines.reduce((sum, l) => sum + l.backlogPcs, 0)
    return {
      productionDate: a.productionDate,
      collectDate: a.collectDate,
      allocationStatus: a.allocationStatus,
      plannedQtyPcs: planned,
      backlogPcs: backlog,
      overloadMinutes: a.overloadMinutes ?? 0,
    }
  })

  return {
    daysWithOverload: response.weeklySummary.daysWithOverload,
    totalOverloadMinutes: totalOverloadMinutes,
    totalBacklogPcs: totalBacklogPcs,
    allocationDetails,
  }
}

// Extract release summary from calculate response.
// Shows the difference between allocated and backlog for release planning.
export function getReleaseInfo(response: WeeklyPlanCalculateResponse): ReleaseInfo {
  let totalAllocated = 0
  let totalBacklog = 0
  let totalOverload = 0
  let totalDemand = 0
  let allocatedDays = 0
  let overloadedDays = 0

  for (const alloc of response.dailyAllocations) {
    const dayAllocated = alloc.lines.reduce((sum, l) => sum + l.plannedQtyPcs, 0)
    const dayBacklog = alloc.lines.reduce((sum, l) => sum + l.backlogPcs, 0)
    // Demand lives on the plan day; join through the same helper as the
    // daily tab so this never invents a per-day demand value.
    const dayDemand = alloc.lines.reduce(
      (sum, line) => sum + planDayDemand(response.plan.lines, line.lineId, alloc.collectDate),
      0,
    )

    totalDemand += dayDemand
    totalAllocated += dayAllocated
    totalBacklog += dayBacklog
    totalOverload += alloc.overloadMinutes ?? 0

    if (dayAllocated > 0) allocatedDays++
    if (alloc.allocationStatus === 'OVERLOAD') overloadedDays++
  }

  return {
    totalAllocated,
    totalBacklog,
    totalDemand,
    totalOverload,
    allocatedDays,
    overloadedDays,
  }
}

// Check if a day has overload status.
export function hasOverload(response: WeeklyPlanCalculateResponse | null | undefined): boolean {
  // Defensive: callers may pass a partial object before the first calculation.
  return (response?.weeklySummary?.daysWithOverload ?? 0) > 0
}

// Check if the plan is operationally ready (all master data complete, no issues).
export function isOperationallyReady(response: WeeklyPlanCalculateResponse | null | undefined): boolean {
  return response?.operationalReady === true
}

// Get the reason why approval/release buttons should be disabled.
// Returns an array of reasons that will be shown in the tooltip.
// Cites business/config blockers (not missing endpoints) per requirements.
export function getApprovalReleaseDisabledReasons(
  response: WeeklyPlanCalculateResponse | null | undefined,
): string[] {
  const reasons: string[] = []

  if (!isOperationallyReady(response)) {
    reasons.push('Stage 4 belum siap operasional (master data atau konfigurasi belum lengkap).')
  }

  if (hasOverload(response)) {
    reasons.push('Ada overload yang perlu disetujui secara eksplisit.')
  }

  reasons.push('Stage 4 belum diaktifkan: migrasi produksi dan keputusan A-02/A-06/A-08 pending.')

  return reasons
}

// Formatted display string for overload info
export function formatOverloadSummary(info: OverloadInfo): string {
  const parts: string[] = []
  parts.push(`${formatNumber(info.daysWithOverload)} hari overload`)
  if (info.totalOverloadMinutes > 0) {
    parts.push(`${formatNumber(info.totalOverloadMinutes)} menit kelebihan`)
  }
  if (info.totalBacklogPcs > 0) {
    parts.push(`backlog ${formatNumber(info.totalBacklogPcs)} pcs`)
  }
  return parts.join(', ')
}