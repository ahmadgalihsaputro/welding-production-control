import type { Prisma, QueueItem, QueueType } from '@prisma/client'

export function hasCompletedSource(rows: Array<{ sourceBarcodePayload: string | null }>): boolean {
  return rows.some((row) => row.sourceBarcodePayload !== null)
}

function legacySourceKey(payload: string | null | undefined): string | null {
  if (!payload) return null
  let record: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(payload)
    if (!parsed || typeof parsed !== 'object') return null
    record = parsed as Record<string, unknown>
  } catch {
    return null
  }
  if (typeof record.partNumber !== 'string' || typeof record.model !== 'string') return null
  const text = (value: unknown): string =>
    typeof value === 'string' ? value.trim().toUpperCase() : ''
  return JSON.stringify([
    text(record.partNumber),
    text(record.model),
    text(record.line),
    text(record.partType),
    text(record.process),
    text(record.storeLocation),
    text(record.kanbanType),
    text(record.nextProcess),
    record.shift,
  ])
}

// Legacy boxes predate sourceBarcodePayload. Their printed kanban keeps the same
// part/model/route/shift fields; operator and box qty differ by design.
export function hasLegacyCompletedSource(
  rows: Array<{ sourceBarcodePayload: string | null; kanban: string }>,
  canonicalPayload: string,
): boolean {
  const expected = legacySourceKey(canonicalPayload)
  if (!expected) return false
  return rows.some(
    (row) => row.sourceBarcodePayload === null && legacySourceKey(row.kanban) === expected,
  )
}

interface QueuePartInput {
  line: string
  process: string
}

export interface CreateCollectQueueItemInput {
  request: {
    partNumber: string
    model: string
    type: QueueType
    process: string | null
    sourceShift: number | null
    qty: number
    scannedAt: Date
    code: string
    barcodePayload: string
    kanbanId: string
    collectPlanId: string | null
    collectDate: Date
    planStatus: 'normal' | 'over_plan' | 'unplanned'
    scanEventId: string
  }
  part: QueuePartInput
  targetShift: number
  sourceBarcodePayload: string | null
}

// Queue numbers are global: order and reorder span the whole active queue.
// Creation takes numbers from the sequence; reorder serializes on this lock.
export const QUEUE_NUMBER_LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext('wpc.queue.number'))"

/**
 * Allocate the next global queue number.
 *
 * Numbers come from the `QueueItem_no_seq` sequence, so a deleted row never
 * frees its number and concurrent inserts cannot collide. The sequence is
 * created by an additive migration. Until that migration runs, fall back to
 * the legacy locked max(no) path so queue creation never breaks.
 */
export async function allocateQueueNo(tx: Prisma.TransactionClient): Promise<number> {
  try {
    const rows = await tx.$queryRaw<Array<{ nextval: bigint }>>`SELECT nextval('"QueueItem_no_seq"') AS nextval`
    return Number(rows[0].nextval)
  } catch (error) {
    if (!isMissingQueueSequence(error)) throw error
    await tx.$executeRawUnsafe(QUEUE_NUMBER_LOCK_SQL)
    const aggregate = await tx.queueItem.aggregate({ _max: { no: true } })
    return (aggregate._max.no ?? 0) + 1
  }
}

function isMissingQueueSequence(error: unknown): boolean {
  const meta = (error as { meta?: { code?: string } } | null)?.meta
  if (meta?.code === '42P01') return true
  return error instanceof Error && error.message.includes('QueueItem_no_seq')
}

export function queueOrderPhases(ids: string[]) {
  if (new Set(ids).size !== ids.length) {
    throw new Error('Daftar urutan antrean berisi id duplikat.')
  }
  return {
    temporary: ids.map((id, index) => ({ id, no: -(index + 1) })),
    final: ids.map((id, index) => ({ id, no: index + 1 })),
  }
}

// One collect kanban becomes exactly one queue item.
export async function createCollectQueueItem(
  tx: Prisma.TransactionClient,
  input: CreateCollectQueueItemInput,
): Promise<QueueItem> {
  const { request, part, targetShift, sourceBarcodePayload } = input
  const queueNo = await allocateQueueNo(tx)
  return tx.queueItem.create({
    data: {
      no: queueNo,
      partNumber: request.partNumber,
      model: request.model,
      type: request.type,
      line: part.line,
      process: null,
      sourceShift: request.sourceShift,
      targetShift,
      kanban: request.code,
      barcodePayload: request.barcodePayload,
      sourceBarcodePayload,
      kanbanId: request.kanbanId,
      collectPlanId: request.collectPlanId,
      collectDate: request.collectDate,
      planStatus: request.planStatus,
      scanEventId: request.scanEventId,
      taken: request.qty,
      stock: 0,
      time: request.scannedAt.toISOString(),
      priority: 'normal',
      status: 'waiting',
    },
  })
}
