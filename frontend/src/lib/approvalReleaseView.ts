// Display helpers for Weekly Plan preview and Stage 4 status.
import type { WeeklyPlanCalculateResponse, WeeklyPlanStatus, WeeklyProductionPlan } from '../types'
import { planDayDemand } from './dailyAllocationView'
import { activeWeeklyPlanLines } from './savedPlanView'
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

export interface WeeklyPlanReadinessSummary {
  masterDataIssues: string[]
  masterDataMissing: boolean
  cycleTimeMissing: boolean
  packagingMissing: boolean
  shiftNeedsReview: boolean
  shiftIssues: string[]
  calendarNeedsReview: boolean
  calendarIssues: string[]
  stage4Disabled: boolean
  otherIssues: boolean
  productionReady: boolean
}

const PLAN_TABS = [
  { value: 'collect', label: 'Qty Collect' },
  { value: 'ringkasan', label: 'Ringkasan Kalkulasi' },
  { value: 'part', label: 'Alokasi per Shift' },
]

const STAGE4_TABS = [
  { value: 'persetujuan', label: 'Persetujuan Overload' },
  { value: 'rilis', label: 'Rilis Produksi' },
]

export function getWeeklyPlanDetailTabs(stage4Enabled: boolean, hasSavedAllocation: boolean) {
  return [
    ...PLAN_TABS,
    ...((stage4Enabled || hasSavedAllocation)
      ? [{ value: 'tersimpan', label: stage4Enabled ? 'Data Tersimpan' : 'Riwayat Alokasi' }]
      : []),
    ...(stage4Enabled ? STAGE4_TABS : []),
    { value: 'history', label: 'History' },
  ]
}

export function isRobotGPilotPlan(plan: WeeklyProductionPlan | null | undefined): boolean {
  const lines = plan ? activeWeeklyPlanLines(plan.lines) : []
  return lines.length > 0 && lines.every((line) =>
    line.line === 'Robot G' && (!line.part || line.part.type === 'Assy'),
  )
}

export function canEditWeeklyPlan(
  status: WeeklyPlanStatus,
  isRobotGPilot: boolean,
  hasSavedAllocation: boolean,
  released: boolean,
): boolean {
  return status === 'draft' || (
    status === 'approved' && isRobotGPilot && hasSavedAllocation && released
  )
}

export function summarizeWeeklyPlanReadiness(
  response: WeeklyPlanCalculateResponse | null | undefined,
): WeeklyPlanReadinessSummary {
  const masterDataIssues = new Set<string>()
  const shiftIssues = new Set<string>()
  const calendarIssues = new Set<string>()
  let cycleTimeMissing = false
  let packagingMissing = false
  let stage4Disabled = false
  let otherIssues = false

  const summarizeDetail = (detail: NonNullable<WeeklyPlanCalculateResponse['readinessDetails']>[number]) => {
    switch (detail.code) {
      case 'CYCLE_TIME_MISSING':
        cycleTimeMissing = true
        masterDataIssues.add(`Cycle Time belum tersedia untuk ${detail.partNumber}.`)
        break
      case 'PACKAGING_MISSING':
        packagingMissing = true
        masterDataIssues.add(`Qty packaging belum valid untuk ${detail.partNumber}.`)
        break
      case 'SHIFT_CONFIG_AMBIGUOUS':
        shiftIssues.add(`Shift ${detail.shift}: ada ${detail.activeRows} konfigurasi aktif.`)
        break
      case 'SHIFT_CONFIG_INCOMPLETE':
        shiftIssues.add(`Shift ${detail.shift}: konfigurasi belum lengkap.`)
        break
      case 'SHIFT_OVERTIME_LIMIT':
        shiftIssues.add(
          `Shift ${detail.shift}: lembur ${detail.actualOvertimeMinutes} menit melebihi batas ${detail.expectedOvertimeMinutes} menit.`,
        )
        break
      case 'NO_ACTIVE_SHIFT':
        shiftIssues.add('Kapasitas shift aktif tidak tersedia.')
        break
      case 'CALENDAR_SOURCE':
        calendarIssues.add('Kalender produksi masih memakai kalender default.')
        break
      case 'NON_WORKING_DAY':
        calendarIssues.add(`Tanggal ${detail.date} bukan hari kerja dalam kalender produksi.`)
        break
      case 'STAGE4_OPERATIONS_DISABLED':
        stage4Disabled = true
        break
      case 'NO_DAILY_ALLOCATIONS':
        otherIssues = true
        break
    }
  }

  if (response?.readinessDetails) {
    for (const detail of response.readinessDetails) summarizeDetail(detail)
  } else {
    const blockers = [
      ...(response?.readinessBlockers ?? []),
      ...(response?.dailyAllocations.flatMap((allocation) => [
        ...allocation.masterDataIssues,
        ...allocation.warnings.filter((warning) => warning.startsWith('NON_WORKING_DAY:')),
      ]) ?? []),
    ]

    for (const blocker of blockers) {
      const separator = blocker.indexOf(':')
      const code = separator < 0 ? blocker : blocker.slice(0, separator)
      const detail = separator < 0 ? '' : blocker.slice(separator + 1).trim()

      if (code === 'CYCLE_TIME_MISSING') {
        cycleTimeMissing = true
        masterDataIssues.add(detail
          ? `Cycle Time belum tersedia untuk ${detail}.`
          : 'Cycle Time belum lengkap untuk sebagian part.')
      } else if (code === 'CYCLE_TIMES_PROVISIONAL') {
        cycleTimeMissing = true
        masterDataIssues.add(detail
          ? `Cycle Time perlu ditinjau untuk ${detail}.`
          : 'Cycle Time perlu ditinjau untuk sebagian part.')
      } else if (code === 'PACKAGING_MISSING') {
        packagingMissing = true
        masterDataIssues.add(detail
          ? `Qty packaging belum valid untuk ${detail}.`
          : 'Qty packaging belum valid untuk sebagian part.')
      } else if (code.startsWith('SHIFT_CONFIG_') || code === 'NO_ACTIVE_SHIFT' || code === 'SHIFT_OVERTIME_LIMIT') {
        shiftIssues.add('Periksa kapasitas dan konfigurasi Master Shift.')
      } else if (code === 'CALENDAR_SOURCE' || code === 'NON_WORKING_DAY') {
        calendarIssues.add('Periksa kalender produksi dan tanggal collect.')
      } else if (code === 'STAGE4_OPERATIONS_DISABLED') {
        stage4Disabled = true
      } else {
        otherIssues = true
      }
    }
  }

  const masterDataMissing = masterDataIssues.size > 0
    || (response?.weeklySummary.daysWithMasterDataMissing ?? 0) > 0

  return {
    masterDataIssues: [...masterDataIssues],
    masterDataMissing,
    cycleTimeMissing,
    packagingMissing,
    shiftNeedsReview: shiftIssues.size > 0,
    shiftIssues: [...shiftIssues],
    calendarNeedsReview: calendarIssues.size > 0,
    calendarIssues: [...calendarIssues],
    stage4Disabled,
    otherIssues,
    productionReady: !masterDataMissing && shiftIssues.size === 0 && calendarIssues.size === 0 && !otherIssues,
  }
}

export function getWeeklyPlanScheduleStatus(input: {
  planStatus: WeeklyPlanStatus
  hasPreview: boolean
  hasSavedAllocation: boolean
  released: boolean
  operationsEnabled: boolean | null
}): { title: string; message: string; tone: 'info' | 'success' } | null {
  if (input.released) {
    return {
      title: 'Sudah dijadwalkan',
      message: 'Jadwal sudah diterbitkan ke Antrean Assy.',
      tone: 'success',
    }
  }
  if (input.planStatus === 'cancelled') return null
  if (input.hasPreview || input.hasSavedAllocation || input.planStatus === 'approved') {
    if (input.operationsEnabled === null) return null
    if (input.operationsEnabled) {
      return {
        title: 'Belum dijadwalkan',
        message: 'Alokasi belum diterbitkan ke Antrean Assy.',
        tone: 'info',
      }
    }
    return {
      title: 'Hasil hitung belum dikirim ke Antrean Assy',
      message: 'Hasil preview tidak membuat pekerjaan antrean. Penjadwalan belum diaktifkan.',
      tone: 'info',
    }
  }
  return {
    title: 'Draft tersimpan',
    message: 'Qty Collect tersimpan. Hitung preview untuk melihat alokasi; Antrean Assy belum berubah.',
    tone: 'info',
  }
}

export function isReadinessWarning(warning: string): boolean {
  return /^(SHIFT_CONFIG_|SHIFT_OVERTIME_LIMIT:|NO_ACTIVE_SHIFT:|CALENDAR_SOURCE:)/.test(warning)
}

export function describeAllocationWarning(warning: string): string {
  const code = warning.split(':', 1)[0]
  switch (code) {
    case 'NON_WORKING_DAY':
      return 'Tanggal ini bukan hari kerja dalam kalender produksi.'
    case 'NO_ACTIVE_SHIFT':
      return 'Kapasitas shift aktif tidak tersedia.'
    case 'OVERLOAD':
      return 'Kapasitas shift tidak cukup; unit yang tidak tertampung menjadi backlog.'
    default:
      return 'Peringatan alokasi perlu ditinjau oleh Admin.'
  }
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

// Check readiness reported by the backend for Stage 4 operations.
export function isOperationallyReady(response: WeeklyPlanCalculateResponse | null | undefined): boolean {
  return response?.operationalReady === true
}

// Get the reason why approval/release buttons should be disabled.
// Returns an array of reasons that will be shown in the tooltip.
export function getApprovalReleaseDisabledReasons(
  response: WeeklyPlanCalculateResponse | null | undefined,
): string[] {
  const reasons: string[] = []
  const readiness = summarizeWeeklyPlanReadiness(response)

  if (!response) {
    reasons.push('Hitung preview sebelum melanjutkan.')
  } else if (!readiness.productionReady) {
    reasons.push('Prasyarat produksi belum terpenuhi.')
  }

  if (hasOverload(response)) {
    reasons.push('Ada overload yang perlu disetujui secara eksplisit.')
  }

  if (readiness.stage4Disabled) {
    reasons.push('Operasi produksi belum dibuka oleh Admin sistem.')
  }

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
