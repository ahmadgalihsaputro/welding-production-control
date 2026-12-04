import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  // Check StockItem -> ProductionPart links
  const stocks = await prisma.stockItem.findMany({
    include: { productionPart: true }
  })

  let linked = 0
  let unlinked = 0
  for (const s of stocks) {
    if (s.productionPart) {
      linked++
    } else {
      unlinked++
      console.log(`UNLINKED: ${s.partNumber}`)
    }
  }
  console.log(`StockItem linked: ${linked}, unlinked: ${unlinked}`)

  // Verify each ProductionPart has StockItem
  const parts = await prisma.productionPart.findMany({
    include: { stockItem: true }
  })

  for (const p of parts) {
    if (!p.stockItem) {
      console.log(`ProductionPart ${p.partNumber} has NO StockItem`)
    }
  }

  await prisma.$disconnect()
}

main()