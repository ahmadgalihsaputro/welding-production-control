import { Prisma, type CollectPlan } from '@prisma/client'
import { z } from 'zod'
import { calcPlanKanban, reportQtyMismatches, resolveQtyPerKanban } from '../../shared/kanbanMaster.js'
import { prisma } from '../../shared/prisma.js'

export function toDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null
  return date
}

const dateOnly = z.string().refine((value) => toDateOnly(value) !== null, {
  message: 'Must be a valid YYYY-MM-DD date.',
})
const collectShift = z.union([z.literal(1), z.literal(2)])

export const collectPlanCreateSchema = z.object({
  collectDate: dateOnly,
  deliveryDate: dateOnly.nullish(),
  period: z.number().int().min(1).max(16).nullish(),
  collectShift,
  line: z.string().trim().min(1),
  partNumber: z.string().trim().min(1),
  planPcs: z.number().int().positive(),
  note: z.string().nullish(),
})

export const collectPlanUpdateSchema = z.object({
  collectDate: dateOnly.optional(),
  deliveryDate: dateOnly.nullish(),
  period: z.number().int().min(1).max(16).nullish(),
  collectShift: collectShift.optional(),
  line: z.string().trim().min(1).optional(),
  partNumber: z.string().trim().min(1).optional(),
  planPcs: z.number().int().positive().optional(),
  note: z.string().nullish(),
  status: z.string().trim().min(1).optional(),
  recalculateKanban: z.boolean().optional(),
})

export type CollectPlanCreateInput = z.infer<typeof collectPlanCreateSchema>
export type CollectPlanUpdateInput = z.infer<typeof collectPlanUpdateSchema>

export const collectPlanPreviewSchema = z.object({
  partNumber: z.string().trim().min(1),
  planPcs: z.number().int().positive(),
})

export async function buildCollectPlanPreview(
  input: z.infer<typeof collectPlanPreviewSchema>,
) {
  const master = await resolvePlanMaster(input.partNumber)
  return {
    partNumber: master.partNumber,
    model: master.model,
    planPcs: input.planPcs,
    qtyPerKanbanMaster: master.qtyPerKanban,
    planKanban: calcPlanKanban(input.planPcs, master.qtyPerKanban),
  }
}

async function resolvePlanMaster(partNumber: string) {
  const normalized = partNumber.trim().toUpperCase()
  const part = await prisma.productionPart.findUnique({ where: { partNumber: normalized } })
  if (!part || part.status !== 'active') {
    throw new Error('Part number is not registered.')
  }
  const model = part.models[0]
  if (!model) throw new Error(`Master part ${normalized} has no model.`)

  const config = await prisma.kanbanPartConfig.findUnique({
    where: { partNumber_model: { partNumber: normalized, model } },
  })
  const stock = await prisma.stockItem.findUnique({
    where: { partNumber: normalized },
    select: { packaging: true },
  })
  const sources = {
    kanbanConfigQty: config?.quantity,
    partPackaging: part.packaging,
    stockPackaging: stock?.packaging,
  }
  const resolved = resolveQtyPerKanban(sources)
  const mismatch = reportQtyMismatches(normalized, sources, resolved)
  if (mismatch) console.warn(mismatch)
  return { partNumber: normalized, model, qtyPerKanban: resolved.value }
}

export async function buildCollectPlanCreateData(input: CollectPlanCreateInput, createdBy: string) {
  const master = await resolvePlanMaster(input.partNumber)
  return {
    collectDate: toDateOnly(input.collectDate)!,
    deliveryDate: input.deliveryDate ? toDateOnly(input.deliveryDate) : null,
    period: input.period ?? null,
    collectShift: input.collectShift,
    line: input.line.trim(),
    partNumber: master.partNumber,
    model: master.model,
    planPcs: input.planPcs,
    planKanban: calcPlanKanban(input.planPcs, master.qtyPerKanban),
    qtyPerKanbanAtPlan: master.qtyPerKanban,
    note: input.note?.trim() || null,
    createdBy,
  }
}

export async function buildCollectPlanUpdateData(
  current: CollectPlan,
  input: CollectPlanUpdateInput,
): Promise<Prisma.CollectPlanUncheckedUpdateInput> {
  const data: Prisma.CollectPlanUncheckedUpdateInput = {}
  if (input.collectDate !== undefined) data.collectDate = toDateOnly(input.collectDate)!
  if (input.deliveryDate !== undefined) {
    data.deliveryDate = input.deliveryDate ? toDateOnly(input.deliveryDate) : null
  }
  if (input.period !== undefined) data.period = input.period
  if (input.collectShift !== undefined) data.collectShift = input.collectShift
  if (input.line !== undefined) data.line = input.line.trim()
  if (input.note !== undefined) data.note = input.note?.trim() || null
  if (input.status !== undefined) data.status = input.status.trim()

  let partNumber = current.partNumber
  let changedMaster: Awaited<ReturnType<typeof resolvePlanMaster>> | null = null
  if (input.partNumber !== undefined) {
    const master = await resolvePlanMaster(input.partNumber)
    partNumber = master.partNumber
    data.partNumber = master.partNumber
    data.model = master.model
    if (master.partNumber !== current.partNumber) changedMaster = master
  }
  if (input.planPcs !== undefined) data.planPcs = input.planPcs

  // Historical qty snapshot stays unchanged unless recalculation or master part change requires it.
  if (input.recalculateKanban === true || changedMaster) {
    const master = changedMaster ?? (await resolvePlanMaster(partNumber))
    data.planKanban = calcPlanKanban(input.planPcs ?? current.planPcs, master.qtyPerKanban)
    data.qtyPerKanbanAtPlan = master.qtyPerKanban
    if (input.partNumber === undefined) data.model = master.model
  }
  return data
}

export type CollectPlanSummary = CollectPlan & {
  plannedPcs: number
  plannedKanban: number
  remainingPcs: number
  remainingKanban: number
}

export function toCollectPlanSummary(plan: CollectPlan): CollectPlanSummary {
  return {
    ...plan,
    plannedPcs: plan.planPcs,
    plannedKanban: plan.planKanban,
    remainingPcs: Math.max(0, plan.planPcs - plan.scannedPcs),
    remainingKanban: Math.max(0, plan.planKanban - plan.scannedKanban),
  }
}
