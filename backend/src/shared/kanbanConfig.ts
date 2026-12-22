import { prisma } from './prisma.js'

export interface KanbanConfigFallback {
  quantity: number
  storeLocation: string
  kanbanType?: string | null
  nextProcess?: string | null
}

/**
 * Get kanban quantity with fallback chain:
 * KanbanPartConfig.quantity → ProductionPart.packaging → StockItem.packaging (default 1)
 */
export async function getKanbanQuantity(
  partNumber: string,
  model: string,
): Promise<number | null> {
  const config = await prisma.kanbanPartConfig.findUnique({
    where: { partNumber_model: { partNumber, model } },
    select: { quantity: true },
  })
  if (config?.quantity) return config.quantity

  // Fallback to ProductionPart.packaging
  const part = await prisma.productionPart.findUnique({
    where: { partNumber },
    select: { packaging: true },
  })
  if (part?.packaging) return part.packaging

  // Fallback to StockItem.packaging (default is 1)
  const stock = await prisma.stockItem.findUnique({
    where: { partNumber },
    select: { packaging: true },
  })
  return stock?.packaging ?? 1
}

/**
 * Get store location with fallback chain:
 * KanbanPartConfig.storeLocation → StockItem.location
 */
export async function getStoreLocation(
  partNumber: string,
  model: string,
): Promise<string | null> {
  const config = await prisma.kanbanPartConfig.findUnique({
    where: { partNumber_model: { partNumber, model } },
    select: { storeLocation: true },
  })
  if (config?.storeLocation) return config.storeLocation

  // Fallback to StockItem.location
  const stock = await prisma.stockItem.findUnique({
    where: { partNumber },
    select: { location: true },
  })
  return stock?.location ?? null
}

/**
 * Get complete kanban config with fallback for all fields.
 * Returns null if quantity cannot be determined.
 */
export async function getKanbanConfigWithFallback(
  partNumber: string,
  model: string,
): Promise<KanbanConfigFallback | null> {
  const [quantity, storeLocation, config] = await Promise.all([
    getKanbanQuantity(partNumber, model),
    getStoreLocation(partNumber, model),
    prisma.kanbanPartConfig.findUnique({
      where: { partNumber_model: { partNumber, model } },
      select: {
        kanbanType: true,
        nextProcess: true,
      },
    }),
  ])

  if (quantity === null || storeLocation === null) return null

  return {
    quantity,
    storeLocation,
    kanbanType: config?.kanbanType ?? null,
    nextProcess: config?.nextProcess ?? null,
  }
}

/**
 * Check if an inventory location is active.
 */
export async function isLocationActive(code: string): Promise<boolean> {
  const location = await prisma.inventoryLocation.findUnique({
    where: { code },
    select: { status: true },
  })
  return location?.status === 'active'
}