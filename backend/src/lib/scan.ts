import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { prisma } from './prisma.js'
import type { ScanSource } from './scanPrincipal.js'
import {
  createCollectQueueItem,
  hasCompletedSource,
  hasLegacyCompletedSource,
} from './queue.js'
import { resolveSupplierLine } from './materialScan.js'
import { reportQtyMismatches, resolveQtyPerKanban } from './kanbanMaster.js'
import { resolveCollectTargetShift } from './collectShift.js'
import { loadProductionCalendar } from './productionCalendar.js'
import { applyStockMovement } from './stock.js'
import type { ProductionPartType, ScanPartType } from './scanAccess.js'

export const productionPartTypes = [
  'Assy',
  'Sub_Assy',
  'Press_Part',
  'Child_Part',
  'Bolt',
  'Nut',
] as const

// Part types whose scan belongs to the supplier queue, not the collect queue.
export const supplierPartTypes: readonly ProductionPartType[] = ['Press_Part', 'Child_Part', 'Bolt', 'Nut']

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
  partType: z.enum(productionPartTypes),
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

export function getKanbanPartType(code: string): ScanPartType {
  try {
    const payload: unknown = JSON.parse(code.trim())
    if (payload && typeof payload === 'object') {
      const partType = (payload as Record<string, unknown>).partType
      if ((productionPartTypes as readonly string[]).includes(partType as string)) {
        return partType as ProductionPartType
      }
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
  partType: ScanPartType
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
  if (!part || part.status !== 'active' || !(productionPartTypes as readonly string[]).includes(part.type)) {
    return { partType: null, code }
  }

  return { partType: part.type as ProductionPartType, code: partNumber }
}

export type CollectPlanStatus = 'normal' | 'over_plan' | 'unplanned'

export interface ProductionScanValue {
  id: string
  code: string
  requestCode?: string
  partNumber: string
  type: string
  line?: string
  queueItemId?: string
  planStatus?: CollectPlanStatus
  sourceShift?: number | null
  targetShift?: number | null
  collectDate?: string
}

interface CollectScanInput {
  partNumber: string
  model: string
  line: string
  partType: ProductionPartType
  qty: number
  kanbanId: string
  barcodePayload: string
  // Canonical JSON payload only exists for legacy full-payload kanbans. A plain
  // part-number QR has no card identity, so it must never use payload dedupe.
  legacySourcePayload: string | null
  storeLocation: string
  actor: ScanActor
  now: Date
  idempotencyKey?: string | null
}

/** Store Out di Store Assy gagal karena stok kurang atau item stok tidak ada. */
class InsufficientStoreStockError extends Error {}

async function createCollectScan(input: CollectScanInput): Promise<ScanResult<ProductionScanValue>> {
  const { partNumber, model, line, partType, qty, kanbanId, barcodePayload, legacySourcePayload, actor, now } = input
  const duplicateMessage = `Kanban ${partNumber} · ${model} sedang diproses atau sudah selesai dan tidak dapat discan ulang.`

  const replay = async (
    client: Pick<typeof prisma, 'kanbanScanEvent' | 'queueItem'> = prisma,
  ): Promise<ScanResult<ProductionScanValue> | null> => {
    if (!input.idempotencyKey) return null
    const existing = await client.kanbanScanEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      select: {
        id: true,
        queueItemId: true,
        kanbanId: true,
        partNumber: true,
        line: true,
        sourceShift: true,
        targetShift: true,
        targetDate: true,
        outcome: true,
      },
    })
    if (!existing) return null
    if (!existing.queueItemId) {
      return {
        ok: true,
        value: {
          id: existing.id,
          code: existing.kanbanId,
          requestCode: existing.kanbanId,
          partNumber: existing.partNumber,
          type: partType,
          line: existing.line ?? undefined,
          planStatus: existing.outcome === 'accepted'
            ? 'normal'
            : existing.outcome as CollectPlanStatus,
          sourceShift: existing.sourceShift,
          targetShift: existing.targetShift,
          collectDate: existing.targetDate.toISOString().slice(0, 10),
        },
      }
    }
    const item = await client.queueItem.findUnique({ where: { id: existing.queueItemId } })
    if (!item) return null
    return {
      ok: true,
      value: {
        id: item.id,
        code: item.kanban,
        requestCode: item.kanban,
        partNumber: item.partNumber,
        type: item.type,
        line: item.line ?? undefined,
        queueItemId: item.id,
        planStatus: (item.planStatus as CollectPlanStatus | null) ?? 'normal',
        sourceShift: item.sourceShift,
        targetShift: item.targetShift,
        collectDate: item.collectDate?.toISOString().slice(0, 10),
      },
    }
  }

  const replayed = await replay()
  if (replayed) return replayed

  const [shifts, calendar] = await Promise.all([
    prisma.shiftConfig.findMany({ where: { active: true } }),
    loadProductionCalendar(),
  ])
  // The committed scan event time in Asia/Jakarta is the only shift source.
  const target = resolveCollectTargetShift(now, shifts, calendar)
  if (!target.ok) return { ok: false, status: target.status, message: target.message }
  const targetDate = new Date(`${target.targetDate}T00:00:00.000Z`)
  const scheduleOwnsRobotGQueue =
    process.env.STAGE4_OPERATIONS_ENABLED === 'true' && partType === 'Assy' && line === 'Robot G'

  try {
    const scanResult = await prisma.$transaction(async (tx) => {
      // Serialize retries of one transaction id; different scans keep their own lock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.idempotencyKey ?? kanbanId})::bigint)`
      const replayedAfterLock = await replay(tx)
      if (replayedAfterLock) return { replayed: replayedAfterLock }
      if (legacySourcePayload) {
        const [existingQueue, existingRequest, existingEvent, completedBoxes] = await Promise.all([
          tx.queueItem.findFirst({
            where: {
              OR: [{ kanbanId }, { barcodePayload: legacySourcePayload, status: { not: 'complete' } }],
            },
            select: { id: true },
          }),
          tx.productionRequest.findFirst({
            where: { barcodePayload: legacySourcePayload, status: 'pending' },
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
                { sourceBarcodePayload: legacySourcePayload },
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
          hasLegacyCompletedSource(completedBoxes, legacySourcePayload)
        ) {
          throw new DuplicateKanbanError()
        }
      }

      // Store Out: satu scan collect mengambil satu paket Kanban dari Store Assy.
      // applyStockMovement menolak dengan atomic conditional update, jadi scan
      // bersamaan tidak bisa membuat stok negatif.
      try {
        await applyStockMovement(tx, {
          partNumber,
          delta: -qty,
          type: 'Collect Pickup',
          location: input.storeLocation,
          reference: `SCAN:${kanbanId}`,
          user: actor.name,
        })
      } catch (error) {
        if (error instanceof Error && /tidak cukup|tidak ditemukan/.test(error.message)) {
          const stock = await tx.stockItem.findUnique({
            where: { partNumber },
            select: { store: true },
          })
          throw new InsufficientStoreStockError(
            stock
              ? `Stok Store Assy tidak mencukupi untuk Part Number ${partNumber}. Stok tersedia: ${stock.store}, kebutuhan satu Kanban: ${qty}.`
              : `Stok Store Assy untuk Part Number ${partNumber} tidak ditemukan di Master Data.`,
          )
        }
        throw error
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
            scannedPcs: { increment: qty },
            scannedKanban: { increment: 1 },
            ...(overPlan
              ? { overPcs: { increment: qty }, overKanban: { increment: 1 } }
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
          qtyPcs: qty,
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
          idempotencyKey: input.idempotencyKey ?? null,
        },
      })
      const created = scheduleOwnsRobotGQueue ? null : await createCollectQueueItem(tx, {
          request: {
            partNumber,
            model,
            type: partType,
            process: null,
            sourceShift: target.sourceShift,
            qty,
            scannedAt: now,
            code: scanCode,
            barcodePayload,
            kanbanId,
            collectPlanId: activePlan?.id ?? null,
            collectDate: targetDate,
            planStatus,
            scanEventId: event.id,
          },
          part: { line, process: '' },
          targetShift: target.targetShift,
          sourceBarcodePayload: legacySourcePayload,
        })
      if (created) {
        await tx.kanbanScanEvent.update({
          where: { id: event.id },
          data: { queueItemId: created.id },
        })
      }
      await tx.auditLog.create({
        data: {
          title: `Scan collect ${partType} · ${partNumber}`,
          detail: `${partNumber} · ${qty} pcs · scan shift ${target.sourceShift} · target shift ${target.targetShift} · plan ${planStatus} oleh ${actor.name}${auditDetailSuffix(actor)}`,
          type: partType,
          line,
          process: null,
        },
      })
      return { replayed: null, created, scanCode, eventId: event.id, planStatus }
    })
    if (scanResult.replayed) return scanResult.replayed
    return {
      ok: true,
      value: {
        id: scanResult.created?.id ?? scanResult.eventId,
        code: scanResult.created ? scanResult.scanCode : kanbanId,
        requestCode: scanResult.created ? scanResult.scanCode : kanbanId,
        partNumber,
        type: partType,
        line,
        ...(scanResult.created ? { queueItemId: scanResult.created.id } : {}),
        planStatus: scanResult.planStatus,
        sourceShift: target.sourceShift,
        targetShift: target.targetShift,
        collectDate: target.targetDate,
      },
    }
  } catch (error) {
    if (error instanceof InsufficientStoreStockError) {
      return { ok: false, status: 409, message: error.message }
    }
    if (isUniqueViolation(error)) {
      // A concurrent retry with the same idempotency key may have won the insert.
      const replayedAfterRace = await replay()
      if (replayedAfterRace) return replayedAfterRace
    }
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
    !productionPartTypes.includes(part.type) ||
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
  const partType = part.type as ProductionPartType
  return createCollectScan({
    partNumber,
    model,
    line: part.line,
    partType,
    qty: barcode.qty,
    kanbanId: barcode.kanbanId.trim(),
    barcodePayload: canonicalBarcode,
    legacySourcePayload: canonicalBarcode,
    storeLocation: barcode.storeLocation,
    actor,
    now,
  })
}

export async function createProductionScanFromPartNumber(
  partNumber: string,
  actor: ScanActor,
  now: Date = new Date(),
  idempotencyKey?: string | null,
): Promise<ScanResult<ProductionScanValue>> {
  const part = await prisma.productionPart.findUnique({ where: { partNumber } })
  if (!part || part.status !== 'active' || !productionPartTypes.includes(part.type)) {
    return { ok: false, status: 400, message: 'Part tidak ditemukan atau tidak aktif untuk produksi.' }
  }
  if (part.type !== 'Assy' && part.type !== 'Sub_Assy') {
    return { ok: false, status: 400, message: `Part ${partNumber} bukan Assy atau Sub Assy.` }
  }

  const [configs, stock] = await Promise.all([
    prisma.kanbanPartConfig.findMany({ where: { partNumber } }),
    prisma.stockItem.findUnique({ where: { partNumber }, select: { packaging: true, location: true } }),
  ])

  // A plain part-number QR carries no model. Use Master data only: a single
  // model is authoritative; otherwise require exactly one kanban config model.
  const partModels = [...new Set(part.models.map((value) => value.trim().toUpperCase()).filter(Boolean))]
  const configModels = [...new Set(configs.map((config) => config.model.trim().toUpperCase()).filter(Boolean))]
  let model: string
  if (partModels.length === 1) {
    model = partModels[0]
  } else if (configModels.length === 1) {
    model = configModels[0]
  } else {
    return {
      ok: false,
      status: 409,
      message: `Model untuk ${partNumber} ambigu (${partModels.join(', ') || 'tanpa model'}). Scan memerlukan konfigurasi model yang pasti.`,
    }
  }
  const config = configs.find((entry) => entry.model.trim().toUpperCase() === model) ?? null

  let resolvedQty: ReturnType<typeof resolveQtyPerKanban>
  try {
    const qtySources = {
      kanbanConfigQty: config?.quantity,
      partPackaging: part.packaging,
      stockPackaging: stock?.packaging,
    }
    resolvedQty = resolveQtyPerKanban(qtySources)
    const mismatch = reportQtyMismatches(partNumber, qtySources, resolvedQty)
    if (mismatch) console.warn(mismatch)
  } catch {
    return { ok: false, status: 400, message: `Qty per kanban untuk ${partNumber} tidak ditemukan di Master Data.` }
  }

  const storeLocation = config?.storeLocation?.trim() || stock?.location?.trim()
  if (!storeLocation) {
    return { ok: false, status: 400, message: `Store Location untuk ${partNumber} tidak ditemukan di Master Data.` }
  }
  const location = await prisma.inventoryLocation.findUnique({ where: { code: storeLocation } })
  if (!location || location.status !== 'active') {
    return { ok: false, status: 400, message: `Store Location ${storeLocation} tidak aktif atau tidak terdaftar.` }
  }

  return createCollectScan({
    partNumber,
    model,
    line: part.line,
    partType: part.type as ProductionPartType,
    qty: resolvedQty.value,
    kanbanId: randomUUID(),
    barcodePayload: partNumber,
    legacySourcePayload: null,
    storeLocation,
    actor,
    now,
    idempotencyKey,
  })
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
