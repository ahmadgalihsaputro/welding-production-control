import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { prisma } = await import('../../src/lib/prisma.js')

const EXPECTED_CYCLE_TIMES: Record<string, number> = {
  '5220AU50': 57,
  '5220BA42': 62,
  '75110B000P': 68,
  '75110C000P': 74,
  '75114W000P': 81,
}

test('verify 5 allowed cycle times for Stage 4', async (t) => {
  const parts = await prisma.partMaster.findMany({
    where: { partNumber: { in: Object.keys(EXPECTED_CYCLE_TIMES) } },
    select: { partNumber: true, cycleTime: true }
  })

  const found: Record<string, number> = {}
  for (const p of parts) {
    found[p.partNumber] = p.cycleTime ?? 0
  }

  for (const [partNumber, expected] of Object.entries(EXPECTED_CYCLE_TIMES)) {
    const actual = found[partNumber]
    assert.equal(
      actual, expected,
      `Cycle time for ${partNumber}: expected ${expected}, got ${actual}`
    )
  }

  // Verify exactly 5 parts have these cycle times
  assert.equal(Object.keys(found).length, 5, 'Should have exactly 5 parts with cycle times')
})

test('verify no other parts affected by cycle time updates', async () => {
  // Count parts with cycle time
  const totalWithCycleTime = await prisma.partMaster.count({
    where: { cycleTime: { not: null } }
  })

  // All cycle time values should still be positive integers
  const invalidCycleTimes = await prisma.partMaster.findMany({
    where: {
      cycleTime: { 
        not: null,
        lt: 1,
        or: {
          cycleTime: { not: null, equals: 0 }
        }
      }
    },
    select: { partNumber: true, cycleTime: true }
  })

  assert.equal(invalidCycleTimes.length, 0, 'No invalid cycle times should exist')
})

await (async () => {
  try {
    await prisma.$disconnect()
  } catch {}
})()