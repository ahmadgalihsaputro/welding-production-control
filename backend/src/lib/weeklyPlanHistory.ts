import { Prisma } from '@prisma/client'

export type WeeklyPlanHistoryScalar = string | number | boolean | null

export interface WeeklyPlanHistoryChanges extends Prisma.InputJsonObject {
  summary: Record<string, WeeklyPlanHistoryScalar>
  fields: Array<{
    field: string
    before: WeeklyPlanHistoryScalar
    after: WeeklyPlanHistoryScalar
  }>
}

export type WeeklyPlanHistoryAction =
  | 'create'
  | 'edit'
  | 'persist'
  | 'overwrite'
  | 'approve'
  | 'release'
  | 'cancel'

interface WeeklyPlanHistoryEventInput {
  planId: string
  revision: number
  action: WeeklyPlanHistoryAction
  actorId: string | null
  actorName: string
  changes: WeeklyPlanHistoryChanges
}

type HistoryPlan = {
  periodStart: Date
  periodEnd: Date
  notes: string | null
  lines: Array<{
    partNumber: string
    days: Array<{ collectDate: Date; customerCollectQty: number }>
  }>
}

function dateValue(value: Date): string {
  return value.toISOString().slice(0, 10)
}

function changedFields(
  before: ReadonlyMap<string, WeeklyPlanHistoryScalar>,
  after: ReadonlyMap<string, WeeklyPlanHistoryScalar>,
): WeeklyPlanHistoryChanges['fields'] {
  const fields: WeeklyPlanHistoryChanges['fields'] = []
  for (const field of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const previous = before.get(field) ?? null
    const next = after.get(field) ?? null
    if (previous !== next) fields.push({ field, before: previous, after: next })
  }
  return fields
}

function planFields(plan: HistoryPlan): Map<string, WeeklyPlanHistoryScalar> {
  const fields = new Map<string, WeeklyPlanHistoryScalar>([
    ['periodStart', dateValue(plan.periodStart)],
    ['periodEnd', dateValue(plan.periodEnd)],
    ['notes', plan.notes],
  ])
  for (const line of plan.lines) {
    for (const day of line.days) {
      fields.set(
        `lines.${line.partNumber}.days.${dateValue(day.collectDate)}.customerCollectQty`,
        day.customerCollectQty,
      )
    }
  }
  return fields
}

export function createWeeklyPlanHistoryChanges(plan: HistoryPlan): WeeklyPlanHistoryChanges {
  const fields: WeeklyPlanHistoryChanges['fields'] = [
    { field: 'periodStart', before: null, after: dateValue(plan.periodStart) },
    { field: 'periodEnd', before: null, after: dateValue(plan.periodEnd) },
  ]
  if (plan.notes !== null) fields.push({ field: 'notes', before: null, after: plan.notes })
  const dayCount = plan.lines.reduce((sum, line) => sum + line.days.length, 0)
  const customerCollectQty = plan.lines.reduce(
    (sum, line) => sum + line.days.reduce((lineSum, day) => lineSum + day.customerCollectQty, 0),
    0,
  )
  return {
    summary: { lineCount: plan.lines.length, dayCount, customerCollectQty },
    fields,
  }
}

export function editWeeklyPlanHistoryChanges(
  before: HistoryPlan,
  after: HistoryPlan,
): WeeklyPlanHistoryChanges {
  const fields = changedFields(planFields(before), planFields(after))
  const beforeParts = new Set(before.lines.map((line) => line.partNumber))
  const afterParts = new Set(after.lines.map((line) => line.partNumber))
  return {
    summary: {
      addedParts: [...afterParts].filter((partNumber) => !beforeParts.has(partNumber)).length,
      removedParts: [...beforeParts].filter((partNumber) => !afterParts.has(partNumber)).length,
      changedDays: fields.filter((change) => change.field.includes('.days.')).length,
    },
    fields,
  }
}

export async function appendWeeklyPlanHistoryEvent(
  tx: Prisma.TransactionClient,
  input: WeeklyPlanHistoryEventInput,
) {
  return tx.weeklyPlanHistoryEvent.create({
    data: {
      ...input,
      changes: input.changes,
    },
  })
}
