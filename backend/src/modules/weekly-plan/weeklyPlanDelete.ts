import type { Prisma } from '@prisma/client'
import { prisma } from '../../shared/prisma.js'
import { lockWeeklyPlan } from './weeklyPlanReleaseSnapshot.js'
import { publishQueueEventsForItems, type QueueEventItemInput } from '../../shared/scanEvents.js'

export type WeeklyPlanQueueDeleteResult =
  | 'deleted' | 'not-found' | 'not-eligible' | 'has-dependencies' | 'has-production-evidence'

export async function deleteWeeklyPlanWithQueue(id: string): Promise<WeeklyPlanQueueDeleteResult> {
  let removedItems: QueueEventItemInput[] = []
  const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await lockWeeklyPlan(tx, id)
    const plan = await tx.weeklyProductionPlan.findUnique({
      where: { id },
      select: { status: true, previousRevisionId: true },
    })
    if (!plan) return 'not-found'
    if (!['draft', 'approved', 'cancelled'].includes(plan.status)) return 'not-eligible'
    const next = await tx.weeklyProductionPlan.findFirst({
      where: { previousRevisionId: id },
      select: { id: true },
    })
    if (plan.previousRevisionId || next) return 'has-dependencies'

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
    )) return 'has-production-evidence'

    if (items.length > 0) {
      const ids = items.map((item) => item.id)
      const kanbans = items.flatMap((item) => [item.kanban, ...(item.kanbanId ? [item.kanbanId] : [])])
      const [jobs, scans, boxes] = await Promise.all([
        tx.queuePrintJob.count({ where: { queueItemId: { in: ids } } }),
        tx.kanbanScanEvent.count({ where: { OR: [
          { queueItemId: { in: ids } }, { kanbanId: { in: kanbans } },
        ] } }),
        tx.completedBox.count({ where: { OR: [
          { kanban: { in: kanbans } }, { kanbanId: { in: kanbans } },
        ] } }),
      ])
      if (jobs || scans || boxes) return 'has-production-evidence'
      await tx.queueItem.deleteMany({ where: { id: { in: ids } } })
      removedItems = items
    }
    await tx.weeklyPlanReleaseSlot.deleteMany({ where: { planDay: { line: { planId: id } } } })
    await tx.weeklyProductionPlanDay.deleteMany({ where: { line: { planId: id } } })
    await tx.weeklyProductionPlanLine.deleteMany({ where: { planId: id } })
    await tx.weeklyProductionPlan.delete({ where: { id } })
    return 'deleted'
  })
  if (result === 'deleted' && removedItems.length > 0) {
    publishQueueEventsForItems('deleted', removedItems)
  }
  return result
}
