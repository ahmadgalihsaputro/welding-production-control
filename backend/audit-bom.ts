import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const prodPartNumbers = new Set((await prisma.productionPart.findMany({ select: { partNumber: true } })).map(p => p.partNumber))
const stockPartNumbers = new Set((await prisma.stockItem.findMany({ select: { partNumber: true } })).map(s => s.partNumber))

// BOM analysis
const bomRows = await prisma.bomComponent.findMany()

const bomParents = new Set(bomRows.map(b => b.parentPartNumber))
const bomComponents = new Set(bomRows.map(b => b.componentPartNumber))

const prodNotInBom = [...prodPartNumbers].filter(pn => !bomParents.has(pn))
const stockNotInBom = [...stockPartNumbers].filter(pn => !bomComponents.has(pn))
const stockNotInProd = [...stockPartNumbers].filter(pn => !prodPartNumbers.has(pn))

console.log('=== ProductionPart NOT in BOM Parents ===')
console.log(JSON.stringify(prodNotInBom, null, 2))

console.log('\n=== StockItem NOT in BOM Components ===')
console.log(JSON.stringify(stockNotInBom, null, 2))

console.log('\n=== StockItem NOT in ProductionPart (standalone inventory) ===')
console.log(JSON.stringify(stockNotInProd, null, 2))

// Check queue items
const queueItems = await prisma.queueItem.findMany({
  select: { id: true, partNumber: true, status: true, printStatus: true, line: true }
})

const queueByPart = new Map<string, number>()
for (const q of queueItems) {
  queueByPart.set(q.partNumber, (queueByPart.get(q.partNumber) || 0) + 1)
}

console.log('\n=== QueueItem count by PartNumber ===')
console.log(JSON.stringify(Object.fromEntries(queueByPart), null, 2))

const queueItemsNotInProd = queueItems.filter(q => !prodPartNumbers.has(q.partNumber))
console.log('\n=== QueueItem with PartNumber NOT in ProductionPart ===')
console.log(JSON.stringify(queueItemsNotInProd, null, 2))

// Check CompletedBox
const completedBoxes = await prisma.completedBox.findMany({
  select: { id: true, partNumber: true, qty: true, completedAt: true }
})
const boxesNotInProd = completedBoxes.filter(b => !prodPartNumbers.has(b.partNumber))
console.log('\n=== CompletedBox NOT in ProductionPart ===')
console.log(JSON.stringify(boxesNotInProd, null, 2))

// Check LedgerEntry
const ledgerEntries = await prisma.ledgerEntry.findMany({
  select: { id: true, partNumber: true, type: true, qty: true, balance: true }
})
const ledgerNotInProd = ledgerEntries.filter(l => !prodPartNumbers.has(l.partNumber))
console.log('\n=== LedgerEntry NOT in ProductionPart ===')
console.log(JSON.stringify(ledgerNotInProd, null, 2))

// KanbanPartConfig
const kanbanConfigs = await prisma.kanbanPartConfig.findMany({
  select: { partNumber: true, model: true, quantity: true, storeLocation: true, nextProcess: true }
})
const kanbanNotInProd = kanbanConfigs.filter(k => !prodPartNumbers.has(k.partNumber))
console.log('\n=== KanbanPartConfig NOT in ProductionPart ===')
console.log(JSON.stringify(kanbanNotInProd, null, 2))

// Routing
const routings = await prisma.routing.findMany({
  select: { partNumber: true, model: true, version: true, steps: true }
})
const routingNotInProd = routings.filter(r => !prodPartNumbers.has(r.partNumber))
console.log('\n=== Routing NOT in ProductionPart ===')
console.log(JSON.stringify(routingNotInProd, null, 2))

// Check for duplicate part numbers (case sensitivity issue)
const allParts = await prisma.productionPart.findMany({
  select: { partNumber: true }
})
const partNumberCounts: Record<string, number> = {}
for (const p of allParts) {
  const upper = p.partNumber.toUpperCase()
  partNumberCounts[upper] = (partNumberCounts[upper] || 0) + 1
}
const duplicates = Object.entries(partNumberCounts).filter(([_, count]) => count > 1)
console.log('\n=== Duplicate ProductionPart (case-insensitive) ===')
console.log(JSON.stringify(duplicates, null, 2))

const allStock = await prisma.stockItem.findMany({ select: { partNumber: true } })
const stockNumberCounts: Record<string, number> = {}
for (const s of allStock) {
  const upper = s.partNumber.toUpperCase()
  stockNumberCounts[upper] = (stockNumberCounts[upper] || 0) + 1
}
const stockDuplicates = Object.entries(stockNumberCounts).filter(([_, count]) => count > 1)
console.log('\n=== Duplicate StockItem (case-insensitive) ===')
console.log(JSON.stringify(stockDuplicates, null, 2))

await prisma.$disconnect()