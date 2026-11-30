import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { prisma } from './prisma.js'
import type { ScanSource } from './scanPrincipal.js'
import {
  createCollectQueueItem,
  createQueueItemsForRequest,
  hasCompletedSource,
  hasLegacyCompletedSource,
  productionScanRouting,
} from './queue.js'
import { resolveSupplierLine } from './materialScan.js'
import { reportQtyMismatches, resolveQtyPerKanban } from './kanbanMaster.js'
import { resolveCollectTargetShift } from './collectShift.js'

const kanbanBarcodeSchema = z.object({
  version: z.literal(1),
  kanbanId: z.string().min(8).max(128),
  partNumber: z.string().min(1),
  line: z.string().min(1),
  qty: z.number().int().positive(),
  operator: z.string().min(1),
  shift: z.number().int().min(1).max(2),
  model: z.string().min(1),
  storeLocation: z.string().min(1),
  kanbanType: z.enum(['KD', 'Reguler']),
  partType: z.enum(['Assy', 'Sub_Assy']),
  process: z.string().min(1),
  nextProcess: z.string().min(1),
})

const legacyKanbanMessage = 'Kanban lama tanpa kanbanId. Cetak ulang kanban.'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function hasLegacyKanbanBox(boxes: Array<{ kanban: string }>): boolean {
  return boxes.some((box) => {
    try {
      const decoded: unknown = JSON.parse(box.kanban)
      return isRecord(decoded) && decoded.version === 1 && !('kanbanId' in decoded)
    } catch {
      return false
    }
  })
}

const supplierCategories = new Set(['Press Part', 'Child Part', 'Nut', 'Bolt', 'Bolt/Nut'])

export type ScanActor = {
  id: string
  name: string
  kind: 'user' | 'device'
  scannerDeviceId?: string
  source?: ScanSource
}
export type ScanResult<T> = { ok: true; value: T } | { ok: false; status: number; message: string }

function auditDetailSuffix(actor: ScanActor): string {
  return ` | actorKind=${actor.kind}; source=${actor.source ?? 'manual'}${actor.scannerDeviceId ? `; scannerDeviceId=${actor.scannerDeviceId}` : ''}`
}

class DuplicateKanbanError extends Error {}

// Scope a client retry key to one actor and one scanned code so a reused key
// cannot silently replay an older, different material request.
export function scopedIdempotencyKey(
  actor: { id: string; name: string },
  code: string,
  key: string,
): string {
  return createHash('sha256')
    .update(`${actor.id}\n${code.trim().toUpperCase()}\n${key}`)
    .digest('hex')
}

export function deriveHidIdempotencyKey(input: {
  actorId: string
  pairingCode: string | null
  code: string
  now: number
  bucketMs?: number
}): string {
  const bucketMs = input.bucketMs ?? 2000
  return createHash('sha256')
    .update(
      `${input.actorId}\n${input.pairingCode ?? ''}\n${input.code.trim().toUpperCase()}\n${Math.floor(input.now / bucketMs)}`,
    )
    .digest('hex')
}

// Scanner HID mengirim kode pairing sebagai prefix tiap hasil scan: SCN-XXXXXXXX|<barcode>
const scanPrefixPattern = /^(SCN-[A-Z0-9-]+)\s*\|/

export function splitScanCode(rawCode: string | undefined): { deviceCode?: string; code: string } {
  const trimmed = (typeof rawCode === 'string' ? rawCode : '').trim()
  const match = trimmed.match(scanPrefixPattern)
  return match
    ? { deviceCode: match[1], code: trimmed.slice(match[0].length).trim() }
    : { code: trimmed }
}

export function getKanbanPartType(code: string): 'Assy' | 'Sub_Assy' | null {
  try {
    const payload: unknown = JSON.parse(code.trim())
    if (payload && typeof payload === 'object') {
      const partType = (payload as Record<string, unknown>).partType
      if (partType === 'Assy' || partType === 'Sub_Assy') return partType
    }
  } catch {
    // QR part number polos bukan payload kanban.
  }
  return null
}

export type KanbanPartRef = { partNumber: string; line: string; type: string; process: string }
export type KanbanConfigRef = { storeLocation: string; kanbanType: string; nextProcess: string }

export function canonicalKanbanPayload(
  barcode: z.infer<typeof kanbanBarcodeSchema>,
  part: KanbanPartRef,
  config: KanbanConfigRef,
): string {
  const partNumber = barcode.partNumber.trim().toUpperCase()
  const model = barcode.model.trim().toUpperCase()
  return JSON.stringify({
    version: 1,
    kanbanId: barcode.kanbanId.trim(),
    partNumber,
    line: part.line,
    qty: barcode.qty,
    operator: barcode.operator.trim(),
    shift: barcode.shift,
    model,
    storeLocation: config.storeLocation,
    kanbanType: config.kanbanType,
    partType: part.type,
    process: part.process,
    nextProcess: config.nextProcess,
  })
}

export function selectKanbanCode(
  boxes: Array<{ kanban: string }>,
  usedPayloads: Set<string>,
  part: KanbanPartRef,
  configsByModel: Map<string, KanbanConfigRef>,
): string | null {
  for (const box of boxes) {
    let decoded: unknown
    try {
      decoded = JSON.parse(box.kanban)
    } catch {
      continue
    }
    const parsed = kanbanBarcodeSchema.safeParse(decoded)
    if (!parsed.success) continue
    const model = parsed.data.model.trim().toUpperCase()
    const config = configsByModel.get(model)
    if (!config) continue
    const canonical = canonicalKanbanPayload(parsed.data, part, config)
    if (!usedPayloads.has(canonical)) return canonical
  }
  return null
}

export interface ResolvedScanCode {
  partType: 'Assy' | 'Sub_Assy' | null
  code: string
  status?: number
  error?: string
}

export async function resolveKanbanScanCode(rawCode: string): Promise<ResolvedScanCode> {
  const code = rawCode.trim()
  const jsonPartType = getKanbanPartType(code)
  if (jsonPartType) return { partType: jsonPartType, code }

  const partNumber = code.toUpperCase()
  const part = await prisma.productionPart.findUnique({ where: { partNumber } })
  if (!part || part.status !== 'active' || (part.type !== 'Assy' && part.type !== 'Sub_Assy')) {
    return { partType: null, code }
  }

  const [boxes, configs, requests] = await Promise.all([
    prisma.completedBox.findMany({ where: { partNumber }, orderBy: { completedAt: 'asc' } }),
    prisma.kanbanPartConfig.findMany({ where: { partNumber } }),
    prisma.productionRequest.findMany({ where: { partNumber }, select: { barcodePayload: true } }),
  ])
  const configsByModel = new Map<string, KanbanConfigRef>(
    configs.map((config) => [config.model.toUpperCase(), config]),
  )
  const usedPayloads = new Set(
    requests
      .map((request) => request.barcodePayload)
      .filter((payload): payload is string => Boolean(payload)),
  )
  const selected = selectKanbanCode(boxes, usedPayloads, part, configsByModel)
  if (selected) return { partType: part.type, code: selected }
  if (hasLegacyKanbanBox(boxes)) {
    return { partType: part.type, code, status: 422, error: legacyKanbanMessage }
  }
  return {
    partType: part.type,
    code,
    error: `Tidak ada box Kanban untuk ${partNumber} yang siap discan.`,
  }
}

export type CollectPlanStatus = 'normal' | 'over_plan' | 'unplanned'

export interface ProductionScanValue {
  id: string
  code: string
  requestCode?: string
  partNumber: string
  type: string
  queueItemId?: string
  planStatus?: CollectPlanStatus
  targetShift?: number | null
  collectDate?: string
}

interface AssyCollectInput {
  barcode: z.infer<typeof kanbanBarcodeSchema>
  canonicalPayload: string
  partNumber: string
  model: string
  line: string
  actor: ScanActor
  now: Date
}

async function createAssyCollectScan(input: AssyCollectInput): Promise<ScanResult<ProductionScanValue>> {
  const { barcode, canonicalPayload, partNumber, model, line, actor, now } = input
  const kanbanId = barcode.kanbanId.trim()
  const duplicateMessage = `Kanban ${partNumber} · ${model} sedang diproses atau sudah selesai dan tidak dapat discan ulang.`

  const shifts = await prisma.shiftConfig.findMany({ where: { active: true } })
  const target = resolveCollectTargetShift(now, shifts)
  if (!target.ok) return { ok: false, status: target.status, message: target.message }
  const targetDate = new Date(`${target.targetDate}T00:00:00.000Z`)

  try {
    const queueItem = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${kanbanId})::bigint)`
      const [existingQueue, existingRequest, existingEvent, completedBoxes] = await Promise.all([
        tx.queueItem.findFirst({
          where: {
            OR: [{ kanbanId }, { barcodePayload: canonicalPayload, status: { not: 'complete' } }],
          },
          select: { id: true },
        }),
        tx.productionRequest.findFirst({
          where: { barcodePayload: canonicalPayload, status: 'pending' },
          select: { id: true },
        }),
        tx.kanbanScanEvent.findFirst({
          where: { kanbanId, outcome: { in: ['accepted', 'over_plan', 'unplanned'] } },
          select: { id: true },
        }),
        tx.completedBox.findMany({
          where: {
            OR: [
              { kanbanId },
              { sourceBarcodePayload: canonicalPayload },
              { partNumber, sourceBarcodePayload: null },
            ],
          },
          select: { kanbanId: true, sourceBarcodePayload: true, kanban: true },
        }),
      ])
      if (
        existingQueue ||
        existingRequest ||
        existingEvent ||
        completedBoxes.some((box) => box.kanbanId === kanbanId) ||
        hasCompletedSource(completedBoxes) ||
        hasLegacyCompletedSource(completedBoxes, canonicalPayload)
      ) {
        throw new DuplicateKanbanError()
      }

      await tx.$queryRaw`SELECT "id" FROM "CollectPlan" WHERE "collectDate" = ${targetDate} AND "collectShift" = ${target.targetShift} AND "line" = ${line} AND "partNumber" = ${partNumber} FOR UPDATE`
      const plan = await tx.collectPlan.findUnique({
        where: {
          collectDate_collectShift_line_partNumber: {
            collectDate: targetDate,
            collectShift: target.targetShift,
            line,
            partNumber,
          },
        },
      })
      const activePlan = plan && plan.status === 'active' ? plan : null
      const overPlan = Boolean(activePlan && activePlan.scannedKanban >= activePlan.planKanban)
      const planStatus: CollectPlanStatus = !activePlan ? 'unplanned' : overPlan ? 'over_plan' : 'normal'
      if (activePlan) {
        await tx.collectPlan.update({
          where: { id: activePlan.id },
          data: {
            scannedPcs: { increment: barcode.qty },
            scannedKanban: { increment: 1 },
            ...(overPlan
              ? { overPcs: { increment: barcode.qty }, overKanban: { increment: 1 } }
              : {}),
          },
        })
      }

      const scanCode = `SCAN-${randomUUID()}`
      const event = await tx.kanbanScanEvent.create({
        data: {
          kanbanId,
          partNumber,
          model,
          line,
          qtyPcs: barcode.qty,
          scanAt: now,
          sourceShift: target.sourceShift,
          targetShift: target.targetShift,
          targetDate,
          actorId: actor.id,
          actorName: actor.name,
          actorKind: actor.kind,
          scannerDeviceId: actor.scannerDeviceId ?? null,
          source: actor.source ?? 'manual',
          collectPlanId: activePlan?.id ?? null,
          outcome: planStatus === 'normal' ? 'accepted' : planStatus,
        },
      })
      const created = await createCollectQueueItem(tx, {
        request: {
          partNumber,
          model,
          type: 'Assy',
          process: null,
          sourceShift: target.sourceShift,
          qty: barcode.qty,
          scannedAt: now,
          code: scanCode,
          barcodePayload: canonicalPayload,
          kanbanId,
          collectPlanId: activePlan?.id ?? null,
          collectDate: targetDate,
          planStatus,
          scanEventId: event.id,
        },
        part: { line, process: barcode.process },
        targetShift: target.targetShift,
        sourceBarcodePayload: canonicalPayload,
      })
      await tx.kanbanScanEvent.update({
        where: { id: event.id },
        data: { queueItemId: created.id },
      })
      await tx.auditLog.create({
        data: {
          title: `Scan collect Assy · ${partNumber}`,
          detail: `${partNumber} · ${barcode.qty} pcs · scan shift ${target.sourceShift} · target shift ${target.targetShift} · plan ${planStatus} oleh ${actor.name}${auditDetailSuffix(actor)}`,
          type: 'Assy',
          line,
          process: null,
        },
      })
      return { created, scanCode }
    })
    return {
      ok: true,
      value: {
        id: queueItem.created.id,
        code: queueItem.scanCode,
        requestCode: queueItem.scanCode,
        partNumber,
        type: 'Assy',
        queueItemId: queueItem.created.id,
        planStatus: queueItem.created.planStatus as CollectPlanStatus,
        targetShift: target.targetShift,
        collectDate: target.targetDate,
      },
    }
  } catch (error) {
    if (error instanceof DuplicateKanbanError || isUniqueViolation(error)) {
      return { ok: false, status: 409, message: duplicateMessage }
    }
    throw error
  }
}

export async function createProductionScanRequest(
  code: string,
  actor: ScanActor,
  now: Date = new Date(),
): Promise<ScanResult<ProductionScanValue>> {
  let decoded: unknown
  try {
    decoded = JSON.parse(code.trim())
  } catch {
    return { ok: false, status: 400, message: 'Barcode Kanban tidak berisi payload JSON yang valid.' }
  }
  if (!isRecord(decoded)) {
    return { ok: false, status: 400, message: 'Payload barcode Kanban tidak lengkap atau tidak valid.' }
  }
  if (!('kanbanId' in decoded)) {
    return { ok: false, status: 422, message: legacyKanbanMessage }
  }
  if ('preview' in decoded) {
    return { ok: false, status: 422, message: 'Kanban preview tidak dapat discan. Cetak ulang kanban.' }
  }
  const parsedBarcode = kanbanBarcodeSchema.safeParse(decoded)
  if (!parsedBarcode.success) {
    return { ok: false, status: 400, message: 'Payload barcode Kanban tidak lengkap atau tidak valid.' }
  }
  const barcode = parsedBarcode.data
  const partNumber = barcode.partNumber.trim().toUpperCase()
  const model = barcode.model.trim().toUpperCase()
  const part = await prisma.productionPart.findUnique({ where: { partNumber } })
  if (
    !part ||
    part.status !== 'active' ||
    (part.type !== 'Assy' && part.type !== 'Sub_Assy') ||
    part.type !== barcode.partType
  ) {
    return { ok: false, status: 400, message: 'Part number atau jenis part pada barcode tidak sesuai Master Part.' }
  }
  if (!part.models.includes(model) || part.line !== barcode.line || part.process !== barcode.process) {
    return {
      ok: false,
      status: 400,
      message: `Data line, proses, atau model pada barcode tidak sesuai Master Part untuk ${partNumber}.`,
    }
  }
  const config = await prisma.kanbanPartConfig.findUnique({
    where: { partNumber_model: { partNumber, model } },
  })
  if (
    !config ||
    config.storeLocation !== barcode.storeLocation ||
    config.kanbanType !== barcode.kanbanType ||
    config.nextProcess !== barcode.nextProcess
  ) {
    return { ok: false, status: 400, message: 'Konfigurasi barcode sudah berubah atau tidak sesuai Master Kanban.' }
  }
  const stock = await prisma.stockItem.findUnique({ where: { partNumber }, select: { packaging: true } })
  const qtySources = {
    kanbanConfigQty: config.quantity,
    partPackaging: part.packaging,
    stockPackaging: stock?.packaging,
  }
  const resolvedQty = resolveQtyPerKanban(qtySources)
  const mismatch = reportQtyMismatches(partNumber, qtySources, resolvedQty)
  if (mismatch) console.warn(mismatch)
  if (barcode.qty > resolvedQty.value) {
    return { ok: false, status: 400, message: 'Konfigurasi barcode sudah berubah atau tidak sesuai Master Kanban.' }
  }
  const location = await prisma.inventoryLocation.findUnique({ where: { code: barcode.storeLocation } })
  if (!location || location.status !== 'active') {
    return { ok: false, status: 400, message: 'Store Location pada barcode tidak aktif atau tidak terdaftar.' }
  }
  const canonicalBarcode = canonicalKanbanPayload(barcode, part, config)
  const partType = part.type as 'Assy' | 'Sub_Assy'
  if (partType === 'Assy') {
    return createAssyCollectScan({
      barcode,
      canonicalPayload: canonicalBarcode,
      partNumber,
      model,
      line: part.line,
      actor,
      now,
    })
  }
  const routing = productionScanRouting(partType)
  const duplicateMessage = `Kanban ${partNumber} · ${model} sedang diproses atau sudah selesai dan tidak dapat discan ulang.`
  const request = await prisma
    .$transaction(async (tx) => {
      // Serialize scans of the same kanban so the duplicate check and insert cannot race.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${canonicalBarcode})::bigint)`
      const [existingItem, existingRequest, completedBoxes] = await Promise.all([
        tx.queueItem.findFirst({
          where: { barcodePayload: canonicalBarcode, status: { not: 'complete' } },
        }),
        tx.productionRequest.findFirst({
          where: { barcodePayload: canonicalBarcode, status: 'pending' },
        }),
        tx.completedBox.findMany({
          where: {
            OR: [
              { sourceBarcodePayload: canonicalBarcode },
              { partNumber, sourceBarcodePayload: null },
            ],
          },
          select: { sourceBarcodePayload: true, kanban: true },
        }),
      ])
      if (
        existingItem ||
        existingRequest ||
        hasCompletedSource(completedBoxes) ||
        hasLegacyCompletedSource(completedBoxes, canonicalBarcode)
      ) {
        throw new DuplicateKanbanError()
      }
      const created = await tx.productionRequest.create({
        data: {
          code: `SCAN-${randomUUID()}`,
          barcodePayload: canonicalBarcode,
          partNumber,
          model,
          type: partType,
          line: part.line,
          process: partType === 'Sub_Assy' ? part.process : null,
          qty: barcode.qty,
          sourceShift: barcode.shift,
          targetShift: routing.directQueue ? barcode.shift : null,
          status: routing.status,
        },
      })
      if (routing.directQueue) {
        await createQueueItemsForRequest(tx, {
          request: {
            partNumber,
            model,
            type: partType,
            process: partType === 'Sub_Assy' ? part.process : null,
            sourceShift: barcode.shift,
            qty: barcode.qty,
            scannedAt: new Date(),
            code: created.code,
            barcodePayload: canonicalBarcode,
          },
          part: { line: part.line, process: part.process },
          targetShift: barcode.shift,
          sourceBarcodePayload: canonicalBarcode,
        })
      }
      await tx.auditLog.create({
        data: {
          title: `${routing.auditTitle} · ${partNumber}`,
          detail: `${partNumber} · ${barcode.qty} pcs · Shift ${barcode.shift} · scan ${partType} oleh ${actor.name}${auditDetailSuffix(actor)}`,
          type: partType,
          line: part.line,
          process: partType === 'Sub_Assy' ? part.process : null,
        },
      })
      return created
    })
    .catch((error) => {
      if (error instanceof DuplicateKanbanError) return null
      throw error
    })
  if (!request) {
    return { ok: false, status: 409, message: duplicateMessage }
  }
  return { ok: true, value: request }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'
}

// QR supplier berisi part number polos; payload kanban produksi membawa qty eksplisit.
// shortcut: part number polos memakai packaging sebagai qty satu kanban, upgrade saat QR supply punya qty.
export async function createSupplierQueueRequest(
  code: string,
  actor: ScanActor,
  note?: string,
  idempotencyKey?: string,
): Promise<ScanResult<{ id: string; code: string; partNumber: string; pcsPerBox: number; line: string | null; replayed?: boolean }>> {
  if (idempotencyKey) {
    const existing = await prisma.materialRequest.findUnique({ where: { idempotencyKey } })
    if (existing) return { ok: true, value: { ...existing, replayed: true } }
  }
  const trimmed = code.trim()
  let partNumber = trimmed.toUpperCase()
  let qty: number | undefined
  let payloadLine: unknown
  if (trimmed.startsWith('{')) {
    try {
      const payload: unknown = JSON.parse(trimmed)
      if (payload && typeof payload === 'object') {
        const record = payload as Record<string, unknown>
        if (typeof record.partNumber === 'string') partNumber = record.partNumber.trim().toUpperCase()
        if (Number.isInteger(record.qty) && (record.qty as number) > 0) qty = record.qty as number
        payloadLine = record.line
      }
    } catch {
      // Bukan JSON, dibaca sebagai part number polos.
    }
  }
  if (!partNumber) return { ok: false, status: 400, message: 'Kode scan tidak valid.' }

  const [stock, part] = await Promise.all([
    prisma.stockItem.findUnique({ where: { partNumber } }),
    prisma.productionPart.findUnique({ where: { partNumber } }),
  ])
  if (!stock) {
    return {
      ok: false,
      status: 404,
      message: `Part number ${partNumber} belum terdaftar di Master Data → Inventory Location.`,
    }
  }
  if (!supplierCategories.has(stock.category)) {
    return {
      ok: false,
      status: 400,
      message: `Antrian supplier hanya untuk Press Part, Child Part, Nut, dan Bolt. ${partNumber} adalah ${stock.category}.`,
    }
  }
  const line = resolveSupplierLine(payloadLine, part?.line)
  const quantity = qty ?? (stock.packaging > 0 ? stock.packaging : 1)
  const requestCode = `SQ-${randomUUID()}`
  try {
    const request = await prisma.$transaction(async (tx) => {
      const created = await tx.materialRequest.create({
        data: {
          code: requestCode,
          idempotencyKey,
          kind: 'receiving',
          partNumber,
          boxes: 1,
          pcsPerBox: quantity,
          destination: 'Supplier',
          line,
          stockMovedAtScan: false,
          requester: actor.name,
          note: note ?? `Kanban ${partNumber} masuk antreian supplier.`,
          status: 'waiting',
        },
      })
      await tx.auditLog.create({
        data: {
          title: `Scan kanban supplier ${partNumber}`,
          detail: `${quantity} pcs masuk antreian supplier · ${line ?? 'line belum diisi'} · ${requestCode} · ${actor.name}${auditDetailSuffix(actor)}`,
          type: 'inventory',
          line,
        },
      })
      return created
    })
    return { ok: true, value: request }
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      const existing = await prisma.materialRequest.findUnique({ where: { idempotencyKey } })
      if (existing) return { ok: true, value: { ...existing, replayed: true } }
    }
    if (error instanceof Error && /stok/i.test(error.message)) {
      return { ok: false, status: 409, message: error.message }
    }
    throw error
  }
}
