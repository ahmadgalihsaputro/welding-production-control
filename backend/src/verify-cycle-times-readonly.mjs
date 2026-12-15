import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const EXPECTED = {
  '5220AU50': 57,
  '5220BA42': 62,
  '75110B000P': 68,
  '75110C000P': 74,
  '75114W000P': 81,
}

try {
  const parts = await prisma.productionPart.findMany({
    where: { partNumber: { in: Object.keys(EXPECTED) } },
    select: { partNumber: true, cycleTime: true }
  })

  console.log('Cycle Time Verification Results (read-only):')
  console.log('='.repeat(50))

  const found = {}
  for (const p of parts) {
    found[p.partNumber] = p.cycleTime
  }

  for (const [partNumber, expected] of Object.entries(EXPECTED)) {
    const actual = found[partNumber]
    const status = actual === expected ? 'PASS' : 'FAIL'
    console.log(partNumber + ': expected=' + expected + ', actual=' + actual + ' [' + status + ']')
  }

  console.log('='.repeat(50))
  console.log('Found ' + Object.keys(found).length + ' parts (expected 5)')

  // Check for extra parts
  const allWithCycleTime = await prisma.productionPart.findMany({
    where: { cycleTime: { not: null } },
    select: { partNumber: true, cycleTime: true }
  })

  let extraCount = 0
  for (const p of allWithCycleTime) {
    if (!EXPECTED[p.partNumber] && p.cycleTime !== null) {
      console.log('EXTRA: ' + p.partNumber + ' = ' + p.cycleTime)
      extraCount++
    }
  }
  console.log(extraCount + ' extra parts with cycle time outside Stage 4 fixture')

  if (Object.keys(found).length === 5 && extraCount === 0) {
    console.log('VERIFICATION: PASS')
  } else {
    console.log('VERIFICATION: FAIL')
  }

} catch (error) {
  console.error('ERROR:', error.message)
} finally {
  await prisma.$disconnect()
}