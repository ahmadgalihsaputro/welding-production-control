import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const bomRows = await prisma.bomComponent.findMany({ orderBy: [{ parentPartNumber: 'asc' }, { id: 'asc' }] })

// Full BOM tree
const byParent: Record<string, { pn: string; qty: number }[]> = {}
for (const b of bomRows) {
  ;(byParent[b.parentPartNumber] ??= []).push({ pn: b.componentPartNumber, qty: b.quantityPerAssy })
}

console.log('=== BOM TREE (full) ===')
for (const [parent, comps] of Object.entries(byParent)) {
  console.log(`${parent}:`)
  for (const c of comps) console.log(`  - ${c.pn} x${c.qty}`)
}

// ProdPart full detail
const parts = await prisma.productionPart.findMany({ orderBy: { partNumber: 'asc' } })
console.log('\n=== ProductionPart full ===')
for (const p of parts) {
  console.log(`${p.partNumber} | type=${p.type} | line=${p.line} | proc=${p.process} | pack=${p.packaging} | maxStore=${p.maxStore} | ct=${p.cycleTime} | status=${p.status}`)
}

// Which parts have packaging but no kanban? seed only created 2 kanban configs — which?
const kanban = await prisma.kanbanPartConfig.findMany()
console.log('\n=== KanbanPartConfig existing ===')
for (const k of kanban) console.log(JSON.stringify(k))

// StockItem orphan detail
const orphans = await prisma.stockItem.findMany({ where: { productionPart: null }, orderBy: { partNumber: 'asc' } })
console.log('\n=== Orphan StockItem detail ===')
for (const s of orphans) console.log(`${s.partNumber} | cat=${s.category} | pack=${s.packaging} | store=${s.store} | min=${s.minStock} | qty=${s.quantity}`)

// Linked stock detail
const linked = await prisma.stockItem.findMany({ where: { productionPart: { isNot: null } }, orderBy: { partNumber: 'asc' } })
console.log('\n=== Linked StockItem detail ===')
for (const s of linked) console.log(`${s.partNumber} | cat=${s.category} | pack=${s.packaging} | store=${s.store} | qty=${s.quantity}`)

await prisma.$disconnect()
