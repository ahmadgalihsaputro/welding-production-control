import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'

export function createFixtureScope(label: string) {
  const prefix = `${label}-${randomUUID().replaceAll('-', '').toUpperCase()}-`
  const plans = new Set<string>()
  return {
    prefix,
    ownedKey(key: string) {
      if (!key.startsWith(prefix) || key.length <= prefix.length) {
        throw new Error('Fixture key does not belong to this test run.')
      }
      return key
    },
    recordPlan(id: string) {
      if (!id?.trim()) throw new Error('Fixture plan ID is required.')
      plans.add(id)
    },
    planIds: () => [...plans],
  }
}

type PlanDelegate =
  | 'weeklyProductionPlanDay'
  | 'weeklyProductionPlanLine'
  | 'weeklyProductionPlan'
  | 'weeklyPlanReleaseSlot'
type Planner = {
  [Model in PlanDelegate]: {
    deleteMany(args: NonNullable<Parameters<PrismaClient[Model]['deleteMany']>[0]>): PromiseLike<unknown>
  }
}

export async function cleanupWeeklyPlans(prisma: Planner, scope: ReturnType<typeof createFixtureScope>) {
  const ids = scope.planIds()
  if (!ids.length) return
  await prisma.weeklyPlanReleaseSlot.deleteMany({
    where: { planDay: { line: { planId: { in: ids } } } },
  })
  await prisma.weeklyProductionPlanDay.deleteMany({ where: { line: { planId: { in: ids } } } })
  await prisma.weeklyProductionPlanLine.deleteMany({ where: { planId: { in: ids } } })
  // Successor revisions have an FK to the revision they replaced.
  for (const id of [...ids].reverse()) await prisma.weeklyProductionPlan.deleteMany({ where: { id } })
}
