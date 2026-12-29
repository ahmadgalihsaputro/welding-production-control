import type { Prisma, WeeklyProductionPlanDay } from '@prisma/client'
import { z } from 'zod'
import type { DailyAllocation } from './productionPlanningCore.js'

const pcs = z.number().int().nonnegative()
const shift = z.union([z.literal(1), z.literal(2)])
const snapshotFields = {
  planId: z.string(),
  dayId: z.string(),
  lineId: z.string(),
  partNumber: z.string(),
  line: z.string(),
  model: z.string(),
  process: z.string(),
  type: z.enum(['Assy', 'Sub_Assy']),
  collectDate: z.string(),
  productionDate: z.string(),
  allocationStatus: z.string(),
  qtyPerKanban: pcs.positive(),
  allowPartialBoxes: z.boolean(),
  s1Pcs: pcs,
  s2Pcs: pcs,
  backlogPcs: pcs.optional(),
}
const snapshotSchema = z.discriminatedUnion('version', [
  z.object({
    ...snapshotFields,
    version: z.literal(1),
    units: z.array(z.object({
      shift,
      sequence: pcs,
      pcs: pcs.positive(),
      isPartial: z.boolean(),
    })),
  }),
  z.object({
    ...snapshotFields,
    version: z.literal(2),
    roundedTargetPcs: pcs.nullable(),
    roundingPcs: pcs.nullable(),
    units: z.array(z.object({
      shift,
      sequence: pcs,
      pcs: pcs.positive(),
      isPartial: z.boolean(),
      durationSeconds: z.number().finite().nonnegative(),
    })),
  }),
])

type ReleaseSnapshot = z.infer<typeof snapshotSchema>
type ReleaseLine = {
  planId: string
  partNumber: string
  line: string
  model: string
  createdAt: Date
  qtyPerKanban: number
  qtyPerKanbanSource: string
  part: { type: string; process: string; packaging: number | null; updatedAt: Date }
}
type ReleaseDay = Pick<WeeklyProductionPlanDay,
  'id' | 'lineId' | 'collectDate' | 'customerCollectQty' | 'productionDate' |
  'allocationStatus' | 'targetShift' | 'plannedQtyPcs' | 'backlogPcs' |
  'plannedKanban' | 'partialPcs' | 's1NormalMinutes' | 's2NormalMinutes' | 'allocationSnapshot'
> & { line: ReleaseLine }

function identity(day: ReleaseDay) {
  return {
    planId: day.line.planId,
    dayId: day.id,
    lineId: day.lineId,
    partNumber: day.line.partNumber,
    line: day.line.line,
    model: day.line.model,
    process: day.line.part.process,
    type: day.line.part.type,
    collectDate: day.collectDate.toISOString().slice(0, 10),
    productionDate: day.productionDate?.toISOString().slice(0, 10),
    allocationStatus: day.allocationStatus,
  }
}

export function buildReleaseSnapshot(
  day: ReleaseDay,
  allocation: DailyAllocation,
  line: DailyAllocation['lines'][number],
  allowPartialBoxes: boolean,
): Prisma.InputJsonObject {
  const units = ([1, 2] as const).flatMap((shift) =>
      (shift === 1 ? allocation.s1Units : allocation.s2Units)
        .filter((unit) => unit.partNumber === line.partNumber)
        .map(({ sequence, pcs, isPartial, durationSeconds }) => ({
          shift, sequence, pcs, isPartial, durationSeconds,
        })),
  )
  const snapshot = {
    ...identity(day),
    version: 2,
    collectDate: allocation.collectDate,
    productionDate: allocation.productionDate,
    partNumber: line.partNumber,
    allocationStatus: allocation.allocationStatus,
    qtyPerKanban: line.qtyPerKanban,
    allowPartialBoxes,
    roundedTargetPcs: line.roundedTargetPcs,
    roundingPcs: line.roundingPcs,
    s1Pcs: line.s1Pcs,
    s2Pcs: line.s2Pcs,
    backlogPcs: line.backlogPcs,
    units,
  }
  const parsed = validateSnapshot(day, snapshot)
  if (!parsed) throw new Error(`Invalid allocation snapshot for day ${day.id}.`)
  return parsed
}

function validateSnapshot(day: ReleaseDay, input: unknown): ReleaseSnapshot | null {
  const parsed = snapshotSchema.safeParse(input)
  if (!parsed.success) return null
  const snapshot = parsed.data
  // Process and type are release-time metadata; Master Data may change after release.
  if (!Object.entries(identity(day)).every(([key, value]) =>
    key === 'process' || key === 'type' || snapshot[key as keyof ReleaseSnapshot] === value,
  )) return null
  if (snapshot.version === 2) {
    const { roundedTargetPcs, roundingPcs } = snapshot
    if ((roundedTargetPcs === null) !== (roundingPcs === null) ||
        (roundedTargetPcs !== null &&
          (roundedTargetPcs < day.customerCollectQty ||
           roundingPcs !== roundedTargetPcs - day.customerCollectQty))) return null
  }

  const { plannedQtyPcs, backlogPcs } = day
  if (plannedQtyPcs === null || plannedQtyPcs < 0 || backlogPcs === null || backlogPcs < 0) return null
  if (snapshot.backlogPcs !== undefined) {
    if (snapshot.backlogPcs !== backlogPcs) return null
  } else if (plannedQtyPcs + backlogPcs !== day.customerCollectQty) {
    // Legacy snapshots predate explicit overproduction; keep their daily
    // demand conservation proof.
    return null
  }

  const totals = { 1: 0, 2: 0 }
  const seen = new Set<number>()
  for (const unit of snapshot.units) {
    if (seen.has(unit.sequence)) return null
    const validBox = unit.isPartial
      ? snapshot.allowPartialBoxes && unit.pcs > 0 && unit.pcs < snapshot.qtyPerKanban
      : unit.pcs === snapshot.qtyPerKanban
    if (!validBox) return null
    seen.add(unit.sequence)
    totals[unit.shift] += unit.pcs
  }
  if (totals[1] !== snapshot.s1Pcs || totals[2] !== snapshot.s2Pcs ||
      totals[1] + totals[2] !== plannedQtyPcs) return null

  return snapshot
}

export function readReleaseSnapshot(day: ReleaseDay): ReleaseSnapshot | null {
  if (day.allocationSnapshot !== null) return validateSnapshot(day, day.allocationSnapshot)

  // Legacy day data proves exact units only for a fully allocated, whole-box
  // day in an explicit shift, with no subsequent Master Data edit that might
  // have changed the box size between plan creation and allocation.
  const { targetShift, plannedQtyPcs, plannedKanban, line } = day
  const qtyPerKanban = line.qtyPerKanban
  if ((targetShift !== 1 && targetShift !== 2) ||
      (targetShift === 1 ? day.s2NormalMinutes !== null : day.s1NormalMinutes !== null) ||
      day.allocationStatus !== 'OK' || !day.productionDate || day.partialPcs !== 0 ||
      (day.backlogPcs ?? 0) !== 0 || line.qtyPerKanbanSource === 'default' ||
      !Number.isSafeInteger(qtyPerKanban) || qtyPerKanban <= 0 || line.part.packaging !== qtyPerKanban ||
      line.part.updatedAt > line.createdAt ||
      !plannedQtyPcs || plannedQtyPcs !== day.customerCollectQty ||
      plannedKanban * qtyPerKanban !== plannedQtyPcs) return null

  return validateSnapshot({ ...day, backlogPcs: 0 }, {
    ...identity(day),
    version: 1,
    qtyPerKanban,
    allowPartialBoxes: false,
    s1Pcs: targetShift === 1 ? plannedQtyPcs : 0,
    s2Pcs: targetShift === 2 ? plannedQtyPcs : 0,
    units: Array.from({ length: plannedKanban }, (_, sequence) => ({
      shift: targetShift, sequence, pcs: qtyPerKanban, isPartial: false,
    })),
  })
}

export function savedReleaseCycleTime(snapshot: Prisma.JsonValue | undefined): number | undefined {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) ||
      snapshot.version !== 2 || !Array.isArray(snapshot.units)) return undefined
  const [unit] = snapshot.units
  if (!unit || typeof unit !== 'object' || Array.isArray(unit) ||
      typeof unit.pcs !== 'number' || unit.pcs <= 0 ||
      typeof unit.durationSeconds !== 'number' || unit.durationSeconds <= 0) return undefined
  return unit.durationSeconds / unit.pcs
}

export async function lockWeeklyPlan(tx: Prisma.TransactionClient, planId: string) {
  await tx.$queryRaw`SELECT id FROM "WeeklyProductionPlan" WHERE id = ${planId} FOR UPDATE`
}
