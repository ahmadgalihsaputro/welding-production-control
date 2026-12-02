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

export function shouldQueueDirectly(partType: string): boolean {
  return partType === 'Sub_Assy' || partType === 'Sub Assy'
}

export function productionScanRouting(partType: string): {
  directQueue: boolean
  status: 'allocated' | 'pending'
  auditTitle: string
} {
  if (shouldQueueDirectly(partType)) {
    return {
      directQueue: true,
      status: 'allocated',
      auditTitle: 'Kanban Sub Assy langsung masuk antrean produksi',
    }
  }
  return {
    directQueue: false,
    status: 'pending',
    auditTitle: 'Permintaan produksi menunggu alokasi',
  }
}

interface QueueRequestInput {
  partNumber: string
  model: string
  type: 'Assy' | 'Sub_Assy'
  process: string | null
  sourceShift: number | null
  qty: number
  scannedAt: Date
  code: string
  barcodePayload: string | null
}

interface QueuePartInput {
  line: string
  process: string
}

export interface CreateQueueItemsInput {
  request: QueueRequestInput
  part: QueuePartInput
  targetShift: number
  sourceBarcodePayload?: string | null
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

// One collect kanban becomes exactly one queue item. BOM explosion stays
// in the legacy Sub_Assy path so collect scans never add implicit child items.
export async function createCollectQueueItem(
  tx: Prisma.TransactionClient,
  input: CreateCollectQueueItemInput,
): Promise<QueueItem> {
  const { request, part, targetShift, sourceBarcodePayload } = input
  const aggregate = await tx.queueItem.aggregate({ _max: { no: true } })
  return tx.queueItem.create({
    data: {
      no: (aggregate._max.no ?? 0) + 1,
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

export async function createQueueItemsForRequest(
  tx: Prisma.TransactionClient,
  input: CreateQueueItemsInput,
): Promise<QueueItem> {
  const { request, part, targetShift, sourceBarcodePayload } = input
  const bom = await tx.bomComponent.findMany({ where: { parentPartNumber: request.partNumber } })
  const componentParts = bom.length
    ? await tx.productionPart.findMany({
        where: { partNumber: { in: bom.map((component) => component.componentPartNumber) } },
      })
    : []
  const componentMap = new Map(componentParts.map((component) => [component.partNumber, component]))
  const subComponents = bom.filter(
    (component) => componentMap.get(component.componentPartNumber)?.type === 'Sub_Assy',
  )

  const aggregate = await tx.queueItem.aggregate({ _max: { no: true } })
  let no = (aggregate._max.no ?? 0) + 1

  const mainItem = await tx.queueItem.create({
    data: {
      no,
      partNumber: request.partNumber,
      model: request.model,
      type: request.type,
      line: part.line,
      process: request.type === 'Sub_Assy' ? (request.process ?? part.process) : null,
      sourceShift: request.sourceShift,
      targetShift,
      kanban: request.code,
      barcodePayload: request.barcodePayload,
      sourceBarcodePayload: sourceBarcodePayload ?? request.barcodePayload,
      taken: request.qty,
      stock: 0,
      time: request.scannedAt.toISOString(),
      priority: 'normal',
      status: 'waiting',
    },
  })

  for (const component of subComponents) {
    const componentPart = componentMap.get(component.componentPartNumber)!
    no += 1
    await tx.queueItem.create({
      data: {
        no,
        partNumber: componentPart.partNumber,
        model: request.model,
        type: 'Sub_Assy',
        line: componentPart.line,
        process: componentPart.process,
        sourceShift: request.sourceShift,
        targetShift,
        kanban: `AUTO-${request.code}-${componentPart.partNumber}`,
        taken: request.qty * component.quantityPerAssy,
        stock: 0,
        time: request.scannedAt.toISOString(),
        priority: 'normal',
        status: 'waiting',
      },
    })
  }

  return mainItem
}
