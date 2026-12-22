import type { Prisma } from '@prisma/client'

export async function syncKanbanQuantity(
  tx: Prisma.TransactionClient,
  partNumber: string,
  packaging: number,
): Promise<void> {
  await tx.kanbanPartConfig.updateMany({
    where: { partNumber: partNumber.trim().toUpperCase() },
    data: { quantity: packaging },
  })
}
