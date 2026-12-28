import type { Prisma } from '@prisma/client'
import { prisma } from '../../shared/prisma.js'
import { appendWeeklyPlanHistoryEvent } from './weeklyPlanHistory.js'
import { lockWeeklyPlan } from './weeklyPlanReleaseSnapshot.js'
import {
  buildWeeklyPlanProgress,
  type QueueItemForProgress,
  type WeeklyPlanProgressResponse,
} from './weeklyPlanProgress.js'

export interface WeeklyPlanCancelItemsInput {
  targetShift: 1 | 2
  queueItemIds?: string[]
  reason?: string
}

export interface WeeklyPlanCancelItemsBlocker {
  id: string
  reason: string
}

export interface WeeklyPlanCancelItemsCancelled {
  id: string
  partNumber: string
  productionDate: string
  pcs: number
}

export interface WeeklyPlanCancelItemsPreserved {
  id: string
  partNumber: string
  productionDate: string
  reason: string
}

export interface WeeklyPlanCancelItemsResponse {
  planId: string
  targetShift: 1 | 2
  cancelled: WeeklyPlanCancelItemsCancelled[]
  preserved: WeeklyPlanCancelItemsPreserved[]
  progress: WeeklyPlanProgressResponse
}

export type WeeklyPlanCancelItemsResult =
  | { kind: 'cancelled'; response: WeeklyPlanCancelItemsResponse }
  | { kind: 'not-found' }
  | { kind: 'invalid-status'; status: string }
  | { kind: 'blocked'; blockers: WeeklyPlanCancelItemsBlocker[] }
  | { kind: 'no-candidates'; preserved: WeeklyPlanCancelItemsPreserved[] }

export class WeeklyPlanCancelItemsConflictError extends Error {}

export interface QueueItemCancelEvidence {
  archived: boolean
  status: string
  printStatus: string
  printedQty: number
  printedKanbans: number
  stock: number
  scanEventId: string | null
  kanbanId: string | null
  collectPlanId: string | null
}

type QueueItemForCancel = QueueItemCancelEvidence & {
  id: string
  no: number
  partNumber: string
  model: string
  line: string | null
  targetShift: number | null
  productionDate: Date | string | null
  taken: number
  kanban: string
}

const queueItemSelect = {
  id: true,
  no: true,
  partNumber: true,
  model: true,
  line: true,
  targetShift: true,
  productionDate: true,
  taken: true,
  printedQty: true,
  printedKanbans: true,
  printStatus: true,
  status: true,
  archived: true,
  stock: true,
  scanEventId: true,
  kanban: true,
  kanbanId: true,
  collectPlanId: true,
} as const

function dateKey(value: Date | string | null): string {
  if (!value) return ''
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  }
  return String(value).slice(0, 10)
}

export function queueItemCancelBlockReason(item: QueueItemCancelEvidence): string | null {
  if (item.archived) return 'Antrean sudah dibatalkan.'
  if (item.status === 'complete') return 'Antrean sudah selesai.'
  if (item.status !== 'waiting') return 'Antrean sedang diproses.'
  if (item.printStatus === 'printing') return 'Antrean sedang dicetak.'
  if (item.printStatus === 'unknown') return 'Status cetak belum pasti.'
  if (item.printStatus !== 'pending') return 'Antrean sudah dicetak.'
  if (item.printedQty > 0 || item.printedKanbans > 0) return 'Antrean sudah dicetak.'
  if (item.stock !== 0) return 'Stok antrean sudah bergerak.'
  if (item.scanEventId || item.kanbanId || item.collectPlanId) {
    return 'Antrean sudah dipindai atau diproses.'
  }
  return null
}

async function collectEvidenceReasons(
  tx: Prisma.TransactionClient,
  items: QueueItemForCancel[],
): Promise<Map<string, string>> {
  const reasons = new Map<string, string>()
  if (items.length === 0) return reasons
  const ids = items.map((item) => item.id)
  const kanbans = [...new Set(items.flatMap((item) =>
    item.kanbanId ? [item.kanban, item.kanbanId] : [item.kanban]))]
  const [jobs, scans, boxes] = await Promise.all([
    tx.queuePrintJob.findMany({
      where: { queueItemId: { in: ids } },
      select: { queueItemId: true },
    }),
    tx.kanbanScanEvent.findMany({
      where: { OR: [
        { queueItemId: { in: ids } },
        { kanbanId: { in: kanbans } },
      ] },
      select: { queueItemId: true, kanbanId: true },
    }),
    tx.completedBox.findMany({
      where: { OR: [
        { kanban: { in: kanbans } },
        { kanbanId: { in: kanbans } },
      ] },
      select: { kanban: true, kanbanId: true },
    }),
  ])
  const jobIds = new Set(jobs.map((job) => job.queueItemId))
  const scanQueueIds = new Set(scans.flatMap((scan) => scan.queueItemId ? [scan.queueItemId] : []))
  const scanKanbans = new Set(scans.map((scan) => scan.kanbanId))
  const boxKanbans = new Set(boxes.flatMap((box) =>
    box.kanbanId ? [box.kanban, box.kanbanId] : [box.kanban]))
  for (const item of items) {
    const itemKanbans = item.kanbanId ? [item.kanban, item.kanbanId] : [item.kanban]
    if (jobIds.has(item.id) || scanQueueIds.has(item.id) ||
        itemKanbans.some((kanban) => scanKanbans.has(kanban))) {
      reasons.set(item.id, 'Antrean memiliki riwayat cetak atau pemindaian.')
    } else if (itemKanbans.some((kanban) => boxKanbans.has(kanban))) {
      reasons.set(item.id, 'Kanban sudah tercatat pada box selesai.')
    }
  }
  return reasons
}

function toProgressItem(item: QueueItemForCancel, archived: boolean): QueueItemForProgress {
  return {
    id: item.id,
    no: item.no,
    partNumber: item.partNumber,
    model: item.model,
    line: item.line,
    targetShift: item.targetShift,
    productionDate: item.productionDate instanceof Date ? item.productionDate : null,
    taken: item.taken,
    printedQty: item.printedQty,
    printedKanbans: item.printedKanbans,
    printStatus: item.printStatus,
    status: item.status,
    archived,
    stock: item.stock,
    scanEventId: item.scanEventId,
    kanbanId: item.kanbanId,
    collectPlanId: item.collectPlanId,
    kanban: item.kanban,
  }
}

function toPreserved(
  preserved: Array<{ item: QueueItemForCancel; reason: string }>,
): WeeklyPlanCancelItemsPreserved[] {
  return preserved.map(({ item, reason }) => ({
    id: item.id,
    partNumber: item.partNumber,
    productionDate: dateKey(item.productionDate),
    reason,
  }))
}

export async function cancelWeeklyPlanItems(
  id: string,
  input: WeeklyPlanCancelItemsInput,
  actor: { id: string; name: string },
): Promise<WeeklyPlanCancelItemsResult> {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await lockWeeklyPlan(tx, id)
    const plan = await tx.weeklyProductionPlan.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        revision: true,
        lines: {
          select: {
            active: true,
            days: { select: { active: true, releaseKey: true, releasedAt: true } },
          },
        },
      },
    })
    if (!plan) return { kind: 'not-found' as const }
    if (plan.status !== 'draft' && plan.status !== 'approved') {
      return { kind: 'invalid-status' as const, status: plan.status }
    }

    await tx.$queryRaw`SELECT q.id FROM "QueueItem" q
      JOIN "WeeklyPlanReleaseSlot" slot ON slot.id = q."weeklyPlanReleaseSlotId"
      JOIN "WeeklyProductionPlanDay" day ON day.id = slot."planDayId"
      JOIN "WeeklyProductionPlanLine" line ON line.id = day."lineId"
      WHERE line."planId" = ${id} ORDER BY q.id FOR UPDATE OF q`
    const planItems = await tx.queueItem.findMany({
      where: { weeklyPlanReleaseSlot: { planDay: { line: { planId: id } } } },
      select: queueItemSelect,
      orderBy: { no: 'asc' },
    }) as QueueItemForCancel[]

    const selectedIds = [...new Set(input.queueItemIds ?? [])]
    const selectedMode = selectedIds.length > 0
    const targetShift = input.targetShift
    const byId = new Map(planItems.map((item) => [item.id, item]))
    const preserved: Array<{ item: QueueItemForCancel; reason: string }> = []
    let candidates: QueueItemForCancel[]

    if (selectedMode) {
      const blockers: WeeklyPlanCancelItemsBlocker[] = []
      const scalarPass: QueueItemForCancel[] = []
      for (const itemId of selectedIds) {
        const item = byId.get(itemId)
        if (!item) {
          blockers.push({ id: itemId, reason: 'Item antrean tidak ditemukan pada rencana ini.' })
          continue
        }
        if (item.targetShift !== targetShift) {
          blockers.push({ id: itemId, reason: 'Item antrean bukan milik shift yang dipilih.' })
          continue
        }
        const reason = queueItemCancelBlockReason(item)
        if (reason) {
          blockers.push({ id: itemId, reason })
          continue
        }
        scalarPass.push(item)
      }
      if (scalarPass.length > 0) {
        const evidence = await collectEvidenceReasons(tx, scalarPass)
        for (const item of scalarPass) {
          const reason = evidence.get(item.id)
          if (reason) blockers.push({ id: item.id, reason })
        }
      }
      if (blockers.length > 0) return { kind: 'blocked' as const, blockers }
      candidates = scalarPass
    } else {
      const activeItems = planItems.filter((item) =>
        item.targetShift === targetShift && !item.archived)
      const scalarPass: QueueItemForCancel[] = []
      for (const item of activeItems) {
        const reason = queueItemCancelBlockReason(item)
        if (reason) preserved.push({ item, reason })
        else scalarPass.push(item)
      }
      const evidence = await collectEvidenceReasons(tx, scalarPass)
      candidates = []
      for (const item of scalarPass) {
        const reason = evidence.get(item.id)
        if (reason) preserved.push({ item, reason })
        else candidates.push(item)
      }
      if (candidates.length === 0) {
        return { kind: 'no-candidates' as const, preserved: toPreserved(preserved) }
      }
    }

    const ids = candidates.map((item) => item.id)
    const updated = await tx.queueItem.updateMany({
      where: {
        id: { in: ids },
        archived: false,
        status: 'waiting',
        printStatus: 'pending',
        printedQty: 0,
        printedKanbans: 0,
        stock: 0,
        scanEventId: null,
        kanbanId: null,
        collectPlanId: null,
      },
      data: { archived: true, archivedAt: new Date(), archivedBy: actor.name },
    })
    if (updated.count !== ids.length) {
      throw new WeeklyPlanCancelItemsConflictError(
        'Antrean berubah saat dibatalkan. Muat ulang dan coba lagi.',
      )
    }

    const updatedPlan = await tx.weeklyProductionPlan.update({
      where: { id },
      data: { revision: { increment: 1 } },
      select: { revision: true },
    })
    const cancelled: WeeklyPlanCancelItemsCancelled[] = candidates.map((item) => ({
      id: item.id,
      partNumber: item.partNumber,
      productionDate: dateKey(item.productionDate),
      pcs: item.taken,
    }))
    const preservedResult = toPreserved(preserved)
    const reasonText = input.reason?.trim() || null
    await appendWeeklyPlanHistoryEvent(tx, {
      planId: id,
      revision: updatedPlan.revision,
      action: 'cancel-queue-items',
      actorId: actor.id,
      actorName: actor.name,
      changes: {
        summary: {
          targetShift,
          mode: selectedMode ? 'selected' : 'all',
          reason: reasonText,
          cancelledCount: cancelled.length,
          cancelledItemIds: cancelled.map((item) => item.id).join(','),
          preservedCount: preservedResult.length,
          preservedItems: preservedResult
            .map((item) => `${item.id}:${item.reason}`)
            .join('; '),
        },
        fields: [{
          field: 'revision',
          before: plan.revision,
          after: updatedPlan.revision,
        }],
      },
    })

    const cancelledIds = new Set(ids)
    const released = plan.status === 'approved' && plan.lines.some((line) =>
      line.active !== false && line.days.some((day) =>
        day.active !== false && (day.releaseKey !== null || day.releasedAt !== null)))
    const progress = buildWeeklyPlanProgress(
      id,
      released,
      planItems.map((item) => toProgressItem(item, cancelledIds.has(item.id) || item.archived)),
    )
    return {
      kind: 'cancelled' as const,
      response: {
        planId: id,
        targetShift,
        cancelled,
        preserved: preservedResult,
        progress,
      },
    }
  })
}
