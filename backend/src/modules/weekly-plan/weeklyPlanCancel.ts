import type { Prisma, WeeklyProductionPlan } from '@prisma/client'
import { prisma } from '../../shared/prisma.js'
import { appendWeeklyPlanHistoryEvent } from './weeklyPlanHistory.js'
import { lockWeeklyPlan } from './weeklyPlanReleaseSnapshot.js'
import { publishQueueEventsForItems, type QueueEventItemInput } from '../../shared/scanEvents.js'

export type WeeklyPlanCancelResult =
  | { kind: 'cancelled'; plan: WeeklyProductionPlan }
  | { kind: 'not-found' }
  | { kind: 'invalid-status' }
  | { kind: 'blocked' }

export class WeeklyPlanQueueChangedError extends Error {}

export async function cancelWeeklyPlanWithQueue(
  id: string,
  actor: { id: string; name: string },
  reason?: string,
): Promise<WeeklyPlanCancelResult> {
  let removedItems: QueueEventItemInput[] = []
  const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await lockWeeklyPlan(tx, id)
    const plan = await tx.weeklyProductionPlan.findUnique({ where: { id } })
    if (!plan) return { kind: 'not-found' as const }
    if (plan.status !== 'draft' && plan.status !== 'approved') return { kind: 'invalid-status' as const }

    await tx.$queryRaw`SELECT q.id FROM "QueueItem" q
      JOIN "WeeklyPlanReleaseSlot" slot ON slot.id = q."weeklyPlanReleaseSlotId"
      JOIN "WeeklyProductionPlanDay" day ON day.id = slot."planDayId"
      JOIN "WeeklyProductionPlanLine" line ON line.id = day."lineId"
      WHERE line."planId" = ${id} ORDER BY q.id FOR UPDATE OF q`
    const items = await tx.queueItem.findMany({
      where: { weeklyPlanReleaseSlot: { planDay: { line: { planId: id } } } },
    })
    if (items.some((item) =>
      item.status !== 'waiting' || item.printStatus !== 'pending' ||
      item.printedQty !== 0 || item.printedKanbans !== 0 || item.stock !== 0 ||
      item.scanEventId || item.kanbanId || item.collectPlanId
    )) return { kind: 'blocked' as const }

    if (items.length > 0) {
      const ids = items.map((item) => item.id)
      const kanbans = items.flatMap((item) => [item.kanban, ...(item.kanbanId ? [item.kanbanId] : [])])
      const [jobs, scans, boxes] = await Promise.all([
        tx.queuePrintJob.count({ where: { queueItemId: { in: ids } } }),
        tx.kanbanScanEvent.count({ where: { OR: [
          { queueItemId: { in: ids } },
          { kanbanId: { in: kanbans } },
        ] } }),
        tx.completedBox.count({ where: { OR: [
          { kanban: { in: kanbans } }, { kanbanId: { in: kanbans } },
        ] } }),
      ])
      if (jobs > 0 || scans > 0 || boxes > 0) return { kind: 'blocked' as const }
      const deleted = await tx.queueItem.deleteMany({ where: { id: { in: ids } } })
      if (deleted.count !== ids.length) throw new WeeklyPlanQueueChangedError()
      removedItems = items
    }
    await tx.weeklyPlanReleaseSlot.deleteMany({ where: { planDay: { line: { planId: id } } } })

    const updated = await tx.weeklyProductionPlan.update({
      where: { id },
      data: {
        status: 'cancelled',
        revision: { increment: 1 },
        cancelReason: reason ?? null,
        cancelledAt: new Date(),
        cancelledByName: actor.name,
      },
    })
    await appendWeeklyPlanHistoryEvent(tx, {
      planId: id,
      revision: updated.revision,
      action: 'cancel',
      actorId: actor.id,
      actorName: actor.name,
      changes: {
        summary: { reason: reason?.trim() || null, removedQueueItems: items.length },
        fields: [{ field: 'status', before: plan.status, after: updated.status }],
      },
    })
    return { kind: 'cancelled' as const, plan: updated }
  })
  if (result.kind === 'cancelled' && removedItems.length > 0) {
    publishQueueEventsForItems('deleted', removedItems)
  }
  return result
}
