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

export interface QueueItemForProgress {
  id: string
  no: number
  partNumber: string
  model: string
  line: string | null
  targetShift: number | null
  productionDate: Date | null
  taken: number
  printedQty: number
  printedKanbans: number
  printStatus: string
  status: string
  archived: boolean
  scanEventId: string | null
  kanbanId: string | null
  collectPlanId: string | null
  kanban: string
  stock?: number
}

function dateKey(value: Date | string | null): string {
  if (!value) return ''
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  }
  return String(value).slice(0, 10)
}

function computeSummary(items: QueueItemForProgress[]): WeeklyPlanProgressSummary {
  const active = items.filter((item) => !item.archived)
  const cancelledUnits = items.filter((item) => item.archived).length
  const plannedUnits = active.length
  const printedUnits = active.filter((item) => item.printedKanbans > 0 || item.printedQty > 0).length
  const remainingUnits = Math.max(plannedUnits - printedUnits, 0)
  const cancelableUnits = active.filter((item) => queueItemCancelableReason(item) === null).length
  const percent = plannedUnits > 0 ? Math.round((printedUnits / plannedUnits) * 100) : null
  return {
    plannedUnits,
    printedUnits,
    remainingUnits,
    cancelledUnits,
    cancelableUnits,
    percent,
  }
}

export function queueItemCancelableReason(item: QueueItemForProgress): string | null {
  if (item.archived) return 'Antrean sudah dibatalkan.'
  if (item.status === 'complete') return 'Antrean sudah selesai.'
  if (item.status !== 'waiting') return 'Antrean sedang diproses.'
  if (item.printStatus === 'printing') return 'Antrean sedang dicetak.'
  if (item.printStatus === 'unknown') return 'Status cetak belum pasti.'
  if (item.printStatus !== 'pending') return 'Antrean sudah dicetak.'
  if (item.printedQty > 0 || item.printedKanbans > 0) return 'Antrean sudah dicetak.'
  if ((item.stock ?? 0) !== 0) return 'Stok antrean sudah bergerak.'
  if (item.scanEventId || item.kanbanId || item.collectPlanId) return 'Antrean sudah dipindai atau diproses.'
  return null
}

export function buildWeeklyPlanProgress(
  planId: string,
  released: boolean,
  queueItems: QueueItemForProgress[],
  generatedAt: string = new Date().toISOString(),
): WeeklyPlanProgressResponse {
  const groupMap = new Map<string, QueueItemForProgress[]>()

  for (const item of queueItems) {
    const shift = item.targetShift === 2 ? 2 : 1
    const date = dateKey(item.productionDate)
    const line = item.line ?? '—'
    const partNumber = item.partNumber
    const model = item.model
    const key = `${line}___${partNumber}___${date}___${shift}`
    const list = groupMap.get(key) ?? []
    list.push(item)
    groupMap.set(key, list)
  }

  const rows: WeeklyPlanProgressRow[] = []
  for (const [key, items] of groupMap.entries()) {
    const [line, partNumber, productionDate, shiftStr] = key.split('___')
    const targetShift = Number(shiftStr) === 2 ? 2 : (1 as const)
    const model = items[0]?.model ?? ''
    const summary = computeSummary(items)
    const sortedItems = [...items].sort((a, b) => a.no - b.no)

    rows.push({
      line,
      partNumber,
      model,
      productionDate,
      targetShift,
      ...summary,
      queueItems: sortedItems.map((item) => {
        const reason = queueItemCancelableReason(item)
        return {
          id: item.id,
          no: item.no,
          kanban: item.kanban,
          taken: item.taken,
          printedQty: item.printedQty,
          printedKanbans: item.printedKanbans,
          printStatus: item.printStatus,
          status: item.status,
          archived: item.archived,
          cancelable: reason === null,
          cancelBlockReason: reason,
        }
      }),
    })
  }

  rows.sort((a, b) => {
    if (a.productionDate !== b.productionDate) return a.productionDate.localeCompare(b.productionDate)
    if (a.targetShift !== b.targetShift) return a.targetShift - b.targetShift
    if (a.line !== b.line) return a.line.localeCompare(b.line)
    return a.partNumber.localeCompare(b.partNumber)
  })

  const shift1Items = queueItems.filter((item) => item.targetShift === 1)
  const shift2Items = queueItems.filter((item) => item.targetShift === 2)

  return {
    planId,
    released,
    generatedAt,
    totals: computeSummary(queueItems),
    shifts: {
      '1': computeSummary(shift1Items),
      '2': computeSummary(shift2Items),
    },
    rows,
  }
}
