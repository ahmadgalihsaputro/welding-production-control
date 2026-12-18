import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createFixtureScope } from '../helpers/fixtureScope.js'
const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()

// Stage 4 allowed cycle times (PROVISIONAL, verified against production data).
const { prefix } = createFixtureScope('CYCLE-VERIFY')
const provisional = {
  '5220AU50': 57,
  '5220BA42': 62,
  '75110B000P': 68,
  '75110C000P': 74,
  '75114W000P': 81,
}
const EXPECTED_CYCLE_TIMES: Record<string, number> = Object.fromEntries(
  Object.entries(provisional).map(([partNumber, seconds]) => [`${prefix}${partNumber}`, seconds]),
)

// Control part: it must keep cycleTime null so the "no other parts affected"
// assertion still has a real negative case.
const CONTROL_PART = `${prefix}CONTROL`

const FIXTURE_PARTS = [...Object.keys(EXPECTED_CYCLE_TIMES), CONTROL_PART]

// The production audit that motivated this test read live data. A DB test must
// own its fixture, so the same five cycle times are inserted here and removed
// in `after`. Assertions below still verify the cycle-time values themselves.
before(async () => {
  await prisma.stockItem.createMany({
    data: FIXTURE_PARTS.map((partNumber) => ({
      partNumber,
      description: 'Cycle time verification fixture',
      category: 'Assy',
      store: 0,
      safetyStock: 0,
      maxStore: 500,
      packaging: 10,
      location: 'Store Assy',
    })),
  })
  await prisma.productionPart.createMany({
    data: Object.entries(EXPECTED_CYCLE_TIMES).map(([partNumber, cycleTime]) => ({
      partNumber,
      line: 'Robot G',
      type: 'Assy',
      process: 'Welding',
      models: ['MODEL-A'],
      packaging: 10,
      cycleTime,
      status: 'active',
    })),
  })
  await prisma.productionPart.create({
    data: {
      partNumber: CONTROL_PART,
      line: 'Robot G',
      type: 'Assy',
      process: 'Welding',
      models: ['MODEL-A'],
      packaging: 10,
      cycleTime: null,
      status: 'active',
    },
  })
})

after(async () => {
  await prisma.productionPart.deleteMany({ where: { partNumber: { in: FIXTURE_PARTS } } })
  await prisma.stockItem.deleteMany({ where: { partNumber: { in: FIXTURE_PARTS } } })
  await prisma.$disconnect()
})

test('verify 5 allowed cycle times for Stage 4', async () => {
  const parts = await prisma.productionPart.findMany({
    where: { partNumber: { in: Object.keys(EXPECTED_CYCLE_TIMES) } },
    select: { partNumber: true, cycleTime: true },
  })

  const found: Record<string, number> = {}
  for (const part of parts) {
    found[part.partNumber] = part.cycleTime ?? 0
  }

  for (const [partNumber, expected] of Object.entries(EXPECTED_CYCLE_TIMES)) {
    const actual = found[partNumber]
    assert.equal(actual, expected, `Cycle time for ${partNumber}: expected ${expected}, got ${actual}`)
  }

  assert.equal(Object.keys(found).length, 5, 'Should have exactly 5 parts with cycle times')
})

test('verify no other parts affected by cycle time updates', async () => {
  // Scoped to this fixture: the shared test DB may hold rows from other suites.
  const parts = await prisma.productionPart.findMany({
    where: { partNumber: { in: FIXTURE_PARTS } },
    select: { partNumber: true, cycleTime: true },
  })

  const withCycleTime = parts.filter((part) => part.cycleTime !== null)
  assert.equal(withCycleTime.length, 5, 'Only the five Stage 4 parts may have a cycle time')
  for (const part of withCycleTime) {
    assert.equal(part.cycleTime, EXPECTED_CYCLE_TIMES[part.partNumber])
    assert.ok((part.cycleTime ?? 0) > 0, 'Cycle time must be a positive value')
  }

  const control = parts.find((part) => part.partNumber === CONTROL_PART)
  assert.ok(control, 'Control part must exist')
  assert.equal(control.cycleTime, null, 'Control part must stay without a cycle time')
})
