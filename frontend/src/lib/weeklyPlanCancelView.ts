import type { WeeklyPlanProgressQueueItem, WeeklyPlanProgressResponse } from './weeklyPlanProgressView'

export type WeeklyPlanCancelShift = 1 | 2

export interface WeeklyPlanCancelItemView extends WeeklyPlanProgressQueueItem {
  line: string
  partNumber: string
  productionDate: string
}

export function getShiftCancelItems(
  progress: WeeklyPlanProgressResponse,
  targetShift: WeeklyPlanCancelShift,
): WeeklyPlanCancelItemView[] {
  return progress.rows
    .filter((row) => row.targetShift === targetShift)
    .flatMap((row) => row.queueItems
      .filter((item) => !item.archived)
      .map((item) => ({
        ...item,
        line: row.line,
        partNumber: row.partNumber,
        productionDate: row.productionDate,
      })))
    .sort((a, b) => {
      if (a.productionDate !== b.productionDate) return a.productionDate.localeCompare(b.productionDate)
      if (a.line !== b.line) return a.line.localeCompare(b.line)
      if (a.partNumber !== b.partNumber) return a.partNumber.localeCompare(b.partNumber)
      return a.no - b.no
    })
}

export function getCancelableIds(items: WeeklyPlanCancelItemView[]): string[] {
  return items.filter((item) => item.cancelable).map((item) => item.id)
}

export function buildCancelItemsInput(
  targetShift: WeeklyPlanCancelShift,
  selectedIds: Iterable<string>,
  eligibleIds: Iterable<string>,
  reason: string,
): {
  targetShift: WeeklyPlanCancelShift
  queueItemIds?: string[]
  reason?: string
} {
  const allowed = new Set(eligibleIds)
  const queueItemIds = [...new Set(selectedIds)].filter((id) => allowed.has(id))
  const trimmedReason = reason.trim()
  return {
    targetShift,
    ...(queueItemIds.length > 0 ? { queueItemIds } : {}),
    ...(trimmedReason ? { reason: trimmedReason } : {}),
  }
}
