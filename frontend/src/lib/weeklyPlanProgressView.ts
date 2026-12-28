export interface WeeklyPlanProgressSummary {
  plannedUnits: number
  printedUnits: number
  remainingUnits: number
  cancelledUnits: number
  cancelableUnits: number
  percent: number | null
}

export interface WeeklyPlanProgressQueueItem {
  id: string
  no: number
  kanban: string
  taken: number
  printedQty: number
  printedKanbans: number
  printStatus: string
  status: string
  archived: boolean
  cancelable: boolean
  cancelBlockReason: string | null
}

export interface WeeklyPlanProgressRow extends WeeklyPlanProgressSummary {
  line: string
  partNumber: string
  model: string
  productionDate: string
  targetShift: 1 | 2
  queueItems: WeeklyPlanProgressQueueItem[]
}

export interface WeeklyPlanProgressResponse {
  planId: string
  released: boolean
  generatedAt: string
  totals: WeeklyPlanProgressSummary
  shifts: Record<'1' | '2', WeeklyPlanProgressSummary>
  rows: WeeklyPlanProgressRow[]
}

// Helper to group progress rows by production date for shift cards
export interface ProgressGroupByDate {
  [date: string]: WeeklyPlanProgressRow[]
}

export function groupProgressRowsByDate(
  rows: WeeklyPlanProgressRow[],
): ProgressGroupByDate {
  const groups: ProgressGroupByDate = {}
  for (const row of rows) {
    if (!groups[row.productionDate]) {
      groups[row.productionDate] = []
    }
    groups[row.productionDate].push(row)
  }
  return groups
}

// Get unique dates from progress rows
export function getProgressDates(rows: WeeklyPlanProgressRow[]): string[] {
  return [...new Set(rows.map((row) => row.productionDate))].sort()
}

export function formatProgressPercent(percent: number | null): string {
  if (percent === null) return '—'
  return `${percent}%`
}

export function formatProgressSummaryText(summary: WeeklyPlanProgressSummary): string {
  if (summary.plannedUnits === 0) return '0 / 0 Kanban'
  return `${summary.printedUnits} / ${summary.plannedUnits} Kanban tercetak (${formatProgressPercent(summary.percent)})`
}

export function findProgressRow(
  rows: WeeklyPlanProgressRow[],
  productionDate: string,
  targetShift: 1 | 2,
  line: string,
  partNumber: string,
): WeeklyPlanProgressRow | undefined {
  return rows.find(
    (row) =>
      row.productionDate === productionDate &&
      row.targetShift === targetShift &&
      row.line === line &&
      row.partNumber === partNumber,
  )
}
