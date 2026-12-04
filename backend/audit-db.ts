import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const counts: number[] = await prisma.$transaction([
  prisma.productionPart.count(),
  prisma.stockItem.count(),
  prisma.kanbanPartConfig.count(),
  prisma.bomComponent.count(),
  prisma.routing.count(),
  prisma.queueItem.count(),
  prisma.completedBox.count(),
  prisma.productionShiftRecord.count(),
  prisma.ngShiftRecord.count(),
  prisma.ledgerEntry.count(),
  prisma.bufferItem.count(),
  prisma.productionRequest.count({ where: { status: 'pending' } }),
  prisma.scheduleItem.count(),
  prisma.materialRequest.count(),
])

const orphanStock = await prisma.stockItem.count({ where: { productionPart: null } })

console.log(JSON.stringify({
  ProductionPart: counts[0],
  StockItem: counts[1],
  KanbanPartConfig: counts[2],
  BOM: counts[3],
  Routing: counts[4],
  QueueItem: counts[5],
  CompletedBox: counts[6],
  ShiftRecord: counts[7],
  NGRecord: counts[8],
  LedgerEntry: counts[9],
  BufferItem: counts[10],
  PendingProdRequest: counts[11],
  ScheduleItem: counts[12],
  MaterialRequest: counts[13],
  OrphanStockItem_NoProdPart: orphanStock,
}, null, 2))

await prisma.$disconnect()