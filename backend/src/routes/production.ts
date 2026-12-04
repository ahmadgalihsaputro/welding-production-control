import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { authenticate, requireRole, type AuthenticatedRequest } from '../middleware/auth.js'
import { prisma } from '../lib/prisma.js'
import { applyStockMovement } from '../lib/stock.js'
import { createProductionScanRequest } from '../lib/scan.js'
import { publishScanEvent, publishQueueEvent, queueEventCategory } from '../lib/scanEvents.js'
import { createQueueItemsForRequest } from '../lib/queue.js'
import {
  AllocationConflictError,
  chooseAllocationShift,
  resolveShiftSlots,
  type ShiftNumber,
} from '../lib/allocation.js'
import { authorizePrint, authorizeQueueMutation, visibleQueueItems } from '../lib/queueAccess.js'
import { queueAllocationError } from '../lib/queueAllocation.js'
import { authorizeScanCode, scanRoles } from '../lib/scanAccess.js'
import { jakartaDateKey } from '../lib/userShift.js'
import { getKanbanQuantity, getStoreLocation } from '../lib/kanbanConfig.js'
import {
  buildCollectPlanCreateData,
  buildCollectPlanPreview,
  buildCollectPlanUpdateData,
  collectPlanCreateSchema,
  collectPlanPreviewSchema,
  collectPlanUpdateSchema,
  toCollectPlanSummary,
  toDateOnly,
} from '../lib/collectPlan.js'

const router = Router()

const queueTypeSchema = z
  .enum(['Assy', 'Sub_Assy', 'Sub Assy'])
  .transform((value): 'Assy' | 'Sub_Assy' => (value === 'Assy' ? 'Assy' : 'Sub_Assy'))

function normalizeQueueType(value: unknown): 'Assy' | 'Sub_Assy' | undefined {
  if (value === 'Assy') return 'Assy'
  if (value === 'Sub_Assy' || value === 'Sub Assy') return 'Sub_Assy'
  return undefined
}

const dateKey = (date = new Date()) => jakartaDateKey(date)


const scanSchema = z.object({
  code: z.string().min(1),
})

router.post(
  '/requests/scan',
  authenticate,
  requireRole(...scanRoles),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = scanSchema.parse(req.body)
      const authorization = authorizeScanCode(req.user!.role, body.code)
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message })
      }
      const result = await createProductionScanRequest(body.code, {
        id: req.user!.id,
        name: req.user!.name,
        kind: 'user',
        source: 'manual',
      })
      if (!result.ok) return res.status(result.status).json({ message: result.message })
      publishScanEvent({
        destination: result.value.type === 'Assy' ? 'assy' : 'sub-assy',
        partNumber: result.value.partNumber,
        requestCode: result.value.code,
        source: 'manual',
        at: new Date().toISOString(),
        ...(result.value.sourceShift ? { sourceShift: result.value.sourceShift } : {}),
        ...(result.value.targetShift ? { targetShift: result.value.targetShift } : {}),
        ...(result.value.collectDate ? { collectDate: result.value.collectDate } : {}),
        ...(result.value.line ? { line: result.value.line } : {}),
      })
      res.status(201).json(result.value)
    } catch (error) {
      next(error)
    }
  },
)

router.get('/audit', authenticate, async (_req, res, next) => {
  try {
    const items = await prisma.auditLog.findMany({
      where: { type: { in: ['Assy', 'Sub_Assy'] } },
      orderBy: { time: 'desc' },
      take: 40,
    })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

router.get('/requests', authenticate, async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const line = typeof req.query.line === 'string' ? req.query.line : undefined
    const type = normalizeQueueType(req.query.type)
    const requests = await prisma.productionRequest.findMany({
      where: {
        ...(status ? { status: status as 'pending' | 'allocated' } : {}),
        ...(line ? { line } : {}),
        ...(type ? { type } : {}),
      },
      orderBy: { scannedAt: 'desc' },
    })
    res.json(requests)
  } catch (error) {
    next(error)
  }
})

const allocateSchema = z.object({
  targetShift: z.number().int().min(1).max(2).optional(),
})

const allocateQueueSchema = z.object({
  targetShift: z.number().int().min(1).max(2),
})

router.post(
  '/requests/:id/allocate',
  authenticate,
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { targetShift } = allocateSchema.parse(req.body)
      const request = await prisma.productionRequest.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!request || request.status !== 'pending') {
        return res.status(404).json({ message: 'Request not found or already allocated.' })
      }

      const part = await prisma.productionPart.findUnique({
        where: { partNumber: request.partNumber },
      })
      if (!part) return res.status(400).json({ message: 'Part not found.' })

      const [shiftRows, queueItems] = await Promise.all([
        prisma.shiftConfig.findMany({ where: { active: true }, orderBy: { start: 'asc' } }),
        prisma.queueItem.findMany({
          where: {
            line: part.line,
            status: { not: 'complete' },
            printStatus: { not: 'printed' },
            targetShift: { in: [1, 2] },
          },
          select: { partNumber: true, targetShift: true, taken: true, printedQty: true },
        }),
      ])
      const shifts = resolveShiftSlots(shiftRows).map((row) => ({
        shift: row.shift,
        active: row.active,
        workHours: row.workHours,
        maxOvertimeMinutes: row.maxOvertimeMinutes,
        start: row.start,
        end: row.end,
        breakStart: row.breakStart,
        breakEnd: row.breakEnd,
      }))
      const partNumbers = Array.from(
        new Set([request.partNumber, ...queueItems.map((item) => item.partNumber)]),
      )
      const parts = await prisma.productionPart.findMany({
        where: { partNumber: { in: partNumbers } },
        select: { partNumber: true, cycleTime: true },
      })
      const cycleTimes = new Map(parts.map((row) => [row.partNumber, row.cycleTime]))

      let decision
      try {
        decision = chooseAllocationShift({
          shifts,
          loads: queueItems
            .filter((item) => item.targetShift)
            .map((item) => ({
              shift: item.targetShift as ShiftNumber,
              remainingQty: Math.max(item.taken - (item.printedQty ?? 0), 0),
              cycleTime: cycleTimes.get(item.partNumber) ?? null,
            })),
          newQty: request.qty,
          newCycleTime: part.cycleTime ?? null,
          requestedShift: (targetShift as ShiftNumber | undefined) ?? null,
        })
      } catch (error) {
        if (error instanceof AllocationConflictError) {
          return res.status(409).json({
            message: error.message,
            suggestedShift: error.suggestedShift,
          })
        }
        throw error
      }
      const allocatedShift = decision.shift
      const loadDetail = decision.loads
        .map((load) => `Shift ${load.shift} ${Math.round(load.loadMinutes)}/${Math.round(load.capacityMinutes)} menit`)
        .join(' · ')

      const queueItem = await prisma.$transaction(async (tx) => {
        const mainItem = await createQueueItemsForRequest(tx, {
          request: { ...request, type: request.type as 'Assy' | 'Sub_Assy' },
          part,
          targetShift: allocatedShift,
          sourceBarcodePayload: request.barcodePayload,
        })

        await tx.productionRequest.update({
          where: { id: request.id },
          data: { status: 'allocated', targetShift: allocatedShift },
        })

        await tx.auditLog.create({
          data: {
            title: `Permintaan ${request.code} dialokasikan ke Shift ${allocatedShift}`,
            detail: `${request.partNumber} · ${request.qty} pcs · ${loadDetail}${decision.warnings.length ? ` · ${decision.warnings.join('; ')}` : ''}`,
            type: request.type,
            line: part.line,
            process: request.type === 'Sub_Assy' ? (request.process ?? part.process) : null,
          },
        })

        return mainItem
      })

      res.json({
        ok: true,
        item: queueItem,
        targetShift: allocatedShift,
        loads: decision.loads,
        warnings: decision.warnings,
      })
    } catch (error) {
      next(error)
    }
  },
)

// Allocates a scanned collect QueueItem that has no target shift yet. The
// update is conditional so two Admins cannot allocate the same item twice.
router.post(
  '/queue/:id/allocate',
  authenticate,
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { targetShift } = allocateQueueSchema.parse(req.body)
      const item = await prisma.queueItem.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!item) return res.status(404).json({ message: 'Queue item not found.' })
      const visible = visibleQueueItems(req.user!.role, [item], req.user!.areas)
      if (visible.length !== 1) {
        return res.status(403).json({ message: 'Kanban di luar area kerja tidak dapat dialokasikan.' })
      }
      const conflict = queueAllocationError(item)
      if (conflict) {
        return res.status(409).json({ message: conflict })
      }

      const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.queueItem.updateMany({
          where: { id: item.id, targetShift: null, status: { not: 'complete' } },
          data: { targetShift },
        })
        if (claimed.count !== 1) return null
        await tx.auditLog.create({
          data: {
            title: `Antrean ${item.partNumber} dialokasikan ke Shift ${targetShift}`,
            detail: `${item.partNumber} · ${item.taken} pcs · ${item.line ?? 'tanpa line'} · oleh ${req.user!.name}`,
            type: item.type,
            line: item.line,
            process: item.process,
          },
        })
        return tx.queueItem.findUniqueOrThrow({ where: { id: item.id } })
      })
      if (!updated) {
        return res.status(409).json({ message: 'Antrean sudah dialokasikan oleh proses lain. Muat ulang daftar.' })
      }

      publishQueueEvent({
        kind: 'updated',
        id: updated.id,
        queueType: queueEventCategory(updated.type),
        partNumber: updated.partNumber,
        line: updated.line,
        targetShift: updated.targetShift,
        targetDate: updated.collectDate?.toISOString().slice(0, 10) ?? null,
        at: new Date().toISOString(),
      })
      return res.json({ ok: true, item: updated })
    } catch (error) {
      next(error)
    }
  },
)

router.delete(
  '/requests/:id',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const request = await prisma.productionRequest.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!request) return res.status(404).json({ message: 'Request not found.' })
      if (request.status !== 'pending') {
        return res.status(400).json({ message: 'Hanya permintaan pending yang dapat dihapus.' })
      }
      await prisma.productionRequest.delete({ where: { id: request.id } })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

router.get('/queue', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const type = normalizeQueueType(req.query.type)
    const line = typeof req.query.line === 'string' ? req.query.line : undefined
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const targetShift = typeof req.query.targetShift === 'string' ? Number(req.query.targetShift) : undefined
    const items = await prisma.queueItem.findMany({
      where: {
        ...(type ? { type } : {}),
        ...(line ? { line } : {}),
        ...(targetShift ? { targetShift } : {}),
        ...(status ? { status: status as 'waiting' | 'running' | 'complete' } : { status: { not: 'complete' } }),
        printStatus: { not: 'printed' },
      },
      orderBy: { no: 'asc' },
    })
    const visible = visibleQueueItems(req.user!.role, items, req.user!.areas)
    const configResults = await Promise.all(
      visible.map(async (item) => ({
        key: `${item.partNumber}:${item.model}`,
        quantity: await getKanbanQuantity(item.partNumber, item.model),
      })),
    )
    const kanbanQuantities = new Map(configResults.map((r) => [r.key, r.quantity]))
    res.json(visible.map((item) => ({
      ...item,
      kanbanQuantity: kanbanQuantities.get(`${item.partNumber}:${item.model}`) ?? null,
    })))
  } catch (error) {
    next(error)
  }
})

router.get('/queue/print-jobs', authenticate, requireRole('leader', 'admin'), async (_req, res, next) => {
  try {
    const jobs = await prisma.queuePrintJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    res.json(jobs)
  } catch (error) {
    next(error)
  }
})

async function buildQueueLabel(item: {
  id: string
  partNumber: string
  model: string
  type: string
  line: string | null
  process: string | null
  sourceShift: number | null
  targetShift: number | null
  taken: number
  printedQty: number
  printedKanbans: number
}) {
  const part = await prisma.productionPart.findUnique({ where: { partNumber: item.partNumber } })
  if (!part) return { error: `Part ${item.partNumber} tidak terdaftar di Master Data.` } as const
  const kanbanConfig = await prisma.kanbanPartConfig.findUnique({
    where: { partNumber_model: { partNumber: item.partNumber, model: item.model } },
  })
  const quantity = kanbanConfig?.quantity ?? (await getKanbanQuantity(item.partNumber, item.model))
  if (quantity === null || quantity === 0) return { error: `Jumlah Kanban untuk ${item.partNumber} belum dikonfigurasi.` } as const
  const storeLocation = kanbanConfig?.storeLocation ?? (await getStoreLocation(item.partNumber, item.model))
  if (!storeLocation) return { error: `Store Location untuk ${item.partNumber} belum dikonfigurasi.` } as const
  const location = await prisma.inventoryLocation.findUnique({ where: { code: storeLocation } })
  if (!location || location.status !== 'active') {
    return { error: `Store Location ${storeLocation} tidak aktif atau tidak terdaftar.` } as const
  }
  const remainingQty = Math.max(item.taken - item.printedQty, 0)
  if (remainingQty === 0) return { error: `Semua kanban ${item.partNumber} sudah dicetak.` } as const
  const labelQuantity = Math.min(quantity, remainingQty)
  return {
    quantity: labelQuantity,
    kanbanNumber: item.printedKanbans + 1,
    totalKanbans: Math.ceil(item.taken / quantity),
    label: {
      kanbanType: kanbanConfig?.kanbanType ?? null,
      partType: item.type,
      partNumber: item.partNumber,
      model: item.model,
      line: item.line ?? part.line,
      process: part.process ?? item.process ?? '',
      quantity: labelQuantity,
      storeLocation: storeLocation,
      nextProcess: kanbanConfig?.nextProcess ?? null,
      // Queue labels carry the part number only, so scanning one can never
      // complete production or mint a second identity for the same box.
      payload: item.partNumber,
      // The label shows the work shift that produced this Kanban, not its target shift.
      shift: item.sourceShift ?? undefined,
      status: 'QUEUE',
    },
  } as const
}

router.get(
  '/queue/:id/label',
  authenticate,
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const item = await prisma.queueItem.findUnique({ where: { id: String(req.params.id) } })
      if (!item || item.status === 'complete' || item.printStatus !== 'pending') {
        return res.status(404).json({ message: 'Queue item not found.' })
      }
      const authorization = authorizePrint(req.user!.role, item, req.user!.areas)
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message })
      }
      const label = await buildQueueLabel(item)
      if ('error' in label) return res.status(400).json({ message: label.error })
      res.json(label)
    } catch (error) {
      next(error)
    }
  },
)

router.post('/queue/:id/label-print', authenticate, requireRole('leader'), (_req, res) => {
  res.status(410).json({ message: 'Gunakan endpoint Windows Spooler untuk mencetak label Kanban.' })
})

const updateQueueSchema = z.object({
  priority: z.enum(['urgent', 'normal', 'low']).optional(),
  targetShift: z.number().int().min(1).max(2).nullable().optional(),
  status: z.enum(['waiting', 'running', 'complete']).optional(),
})

const operatorRoles = ['operator_assy', 'operator_sub_assy', 'operator_both', 'leader']

router.patch(
  '/queue/:id',
  authenticate,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = updateQueueSchema.parse(req.body)
      const existing = await prisma.queueItem.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!existing) return res.status(404).json({ message: 'Queue item not found.' })
      const fields = Object.keys(body)
      const authorization = authorizeQueueMutation(req.user!.role, existing, req.user!.areas, fields)
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message })
      }
      const item = await prisma.queueItem.update({
        where: { id: existing.id },
        data: body,
      })
      res.json(item)
    } catch (error) {
      next(error)
    }
  },
)

const orderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
})

router.put(
  '/queue/order',
  authenticate,
  requireRole(...operatorRoles),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { ids } = orderSchema.parse(req.body)
      const found = await prisma.queueItem.findMany({ where: { id: { in: ids } } })
      if (found.length !== ids.length) {
        return res.status(400).json({ message: 'One or more queue items were not found.' })
      }
      const visible = visibleQueueItems(req.user!.role, found, req.user!.areas)
      if (visible.length !== ids.length) {
        return res.status(403).json({ message: 'Kanban di luar area kerja tidak dapat diurutkan.' })
      }
      await prisma.$transaction(
        ids.map((id, index) =>
          prisma.queueItem.update({ where: { id }, data: { no: index + 1 } }),
        ),
      )
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

router.delete(
  '/queue/:id',
  authenticate,
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const item = await prisma.queueItem.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!item) return res.status(404).json({ message: 'Queue item not found.' })
      if (item.printedQty > 0) {
        return res.status(400).json({ message: 'Antrean yang sudah dicetak tidak dapat dihapus.' })
      }
      await prisma.queueItem.delete({ where: { id: item.id } })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

const printSchema = z.object({
  operator: z.string().min(1).optional(),
})

router.post(
  '/queue/print-kanbans',
  authenticate,
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader'),
  (_req, res) => {
    res.status(410).json({ message: 'Route cetak lama dinonaktifkan. Gunakan cetak label melalui Windows Spooler.' })
  },
)

router.post(
  '/queue/:id/print',
  authenticate,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      printSchema.parse(req.body ?? {})
      const item = await prisma.queueItem.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!item || item.status === 'complete') {
        return res.status(404).json({ message: 'Queue item not found.' })
      }
      const authorization = authorizePrint(req.user!.role, item, req.user!.areas)
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message })
      }
      const directPrintJob = await prisma.queuePrintJob.findFirst({
        where: { queueItemId: item.id },
        select: { id: true },
      })
      if (directPrintJob) {
        return res.status(409).json({
          message: 'Antrean ini memakai alur cetak label. Selesaikan lewat label, bukan cetak produksi, agar stok tidak tercatat dua kali.',
        })
      }

      const part = await prisma.productionPart.findUnique({
        where: { partNumber: item.partNumber },
      })
      const kanbanConfig = await prisma.kanbanPartConfig.findUnique({
        where: { partNumber_model: { partNumber: item.partNumber, model: item.model } },
      })
      if (!part || !kanbanConfig) {
        return res.status(400).json({
          message: `Konfigurasi Kanban untuk ${item.partNumber} · ${item.model} belum tersedia.`,
        })
      }
      if (!kanbanConfig.quantity) {
        return res.status(400).json({
          message: `Jumlah Kanban untuk ${item.partNumber} · ${item.model} belum dikonfigurasi.`,
        })
      }
      const location = await prisma.inventoryLocation.findUnique({
        where: { code: kanbanConfig.storeLocation },
      })
      if (!location || location.status !== 'active') {
        return res.status(400).json({
          message: `Store Location ${kanbanConfig.storeLocation} tidak aktif atau tidak terdaftar.`,
        })
      }

      const remainingQty = Math.max(item.taken - item.printedQty, 0)
      if (remainingQty === 0) {
        return res.status(400).json({
          message: `All kanban for ${item.partNumber} have already been printed.`,
        })
      }
      const stock = await prisma.stockItem.findUnique({
        where: { partNumber: item.partNumber },
      })
      if (!stock) {
        return res.status(400).json({
          message: `Stock item ${item.partNumber} belum terdaftar. Tambahkan di Master Data → Inventory Location.`,
        })
      }

      const totalQty = Math.min(kanbanConfig.quantity, remainingQty)
      const completedKanbans = item.printedKanbans + 1
      const totalKanbans = Math.ceil(item.taken / kanbanConfig.quantity)
      const completedAt = new Date()
      const operatorName = req.user!.name
      const shift = item.targetShift
      if (shift !== 1 && shift !== 2) {
        return res.status(400).json({ message: 'Antrean harus dialokasikan ke shift sebelum cetak.' })
      }
      const kanbanId = randomUUID()
      const barcodePayload = JSON.stringify({
        version: 1,
        kanbanId,
        partNumber: item.partNumber,
        line: item.line ?? part.line,
        qty: totalQty,
        operator: operatorName,
        shift,
        model: item.model,
        storeLocation: kanbanConfig.storeLocation,
        kanbanType: kanbanConfig.kanbanType,
        partType: item.type,
        process: part.process,
        nextProcess: kanbanConfig.nextProcess,
      })

      const { box, nextPrintedQty } = await prisma.$transaction(async (tx) => {
        const createdBox = await tx.completedBox.create({
          data: {
            partNumber: item.partNumber,
            type: item.type,
            line: item.line,
            qty: totalQty,
            kanban: barcodePayload,
            kanbanId,
            sourceBarcodePayload: item.sourceBarcodePayload ?? item.barcodePayload,
            completedAt,
            completedAtEpoch: BigInt(completedAt.getTime()),
            date: dateKey(completedAt),
            operator: operatorName,
            shift: item.targetShift ?? undefined,
            operatorUserId: req.user!.id,
          },
        })

        const printedQty = item.printedQty + totalQty
        await tx.queueItem.update({
          where: { id: item.id },
          data: {
            printedQty,
            printedKanbans: completedKanbans,
            status: printedQty >= item.taken ? 'complete' : 'running',
          },
        })

        await applyStockMovement(tx, {
          partNumber: item.partNumber,
          delta: totalQty,
          type: 'Store In',
          reference: createdBox.kanban,
          user: operatorName,
        })

        await tx.auditLog.create({
          data: {
            title: `Kanban ${item.partNumber} dicetak (${completedKanbans}/${totalKanbans})`,
            detail: `${item.partNumber} · ${totalQty} pcs selesai produksi`,
            type: item.type,
            line: item.line,
            process: item.process,
          },
        })

        return { box: createdBox, nextPrintedQty: printedQty }
      })

      res.json({ ok: true, box, totalQty, completedKanbans, totalKanbans, printedQty: nextPrintedQty })
    } catch (error) {
      next(error)
    }
  },
)

router.get('/results', authenticate, async (req, res, next) => {
  try {
    const date = typeof req.query.date === 'string' ? req.query.date : undefined
    const line = typeof req.query.line === 'string' ? req.query.line : undefined
    const type = normalizeQueueType(req.query.type)
    const records = await prisma.productionShiftRecord.findMany({
      where: {
        ...(date ? { date } : {}),
        ...(line ? { line } : {}),
        ...(type ? { type } : {}),
      },
      orderBy: { createdAt: 'desc' },
    })
    res.json(records)
  } catch (error) {
    next(error)
  }
})

const resultSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  partNumber: z.string().min(1),
  type: queueTypeSchema,
  shift: z.number().int().min(1).max(2),
  ok: z.number().int().nonnegative(),
  ng: z.number().int().nonnegative(),
  line: z.string().min(1),
  process: z.string().optional(),
})

router.post(
  '/results',
  authenticate,
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = resultSchema.parse(req.body)
      const partNumber = body.partNumber.trim().toUpperCase()
      const part = await prisma.productionPart.findUnique({ where: { partNumber } })
      if (!part) return res.status(400).json({ message: 'Part number is not registered.' })

      const date = body.date ?? dateKey()
      const process = body.process ?? ''
      const record = await prisma.productionShiftRecord.upsert({
        where: {
          date_partNumber_type_shift_line_process: {
            date,
            partNumber,
            type: body.type,
            shift: body.shift,
            line: body.line,
            process,
          },
        },
        update: {
          ok: body.ok,
          ng: body.ng,
          operator: req.user!.name,
          time: new Date().toTimeString().slice(0, 8),
          updatedAtEpoch: BigInt(Date.now()),
          operatorUserId: req.user!.id,
        },
        create: {
          date,
          partNumber,
          type: body.type,
          shift: body.shift,
          ok: body.ok,
          ng: body.ng,
          operator: req.user!.name,
          time: new Date().toTimeString().slice(0, 8),
          line: body.line,
          process,
          updatedAtEpoch: BigInt(Date.now()),
          operatorUserId: req.user!.id,
        },
      })

      await prisma.auditLog.create({
        data: {
          title: `Hasil shift ${partNumber} disimpan`,
          detail: `Shift ${body.shift} · OK ${body.ok} · NG ${body.ng}`,
          type: body.type,
          line: body.line,
          process: body.process,
        },
      })

      res.json(record)
    } catch (error) {
      next(error)
    }
  },
)

router.get('/ng', authenticate, async (req, res, next) => {
  try {
    const date = typeof req.query.date === 'string' ? req.query.date : undefined
    const line = typeof req.query.line === 'string' ? req.query.line : undefined
    const records = await prisma.ngShiftRecord.findMany({
      where: {
        ...(date ? { date } : {}),
        ...(line ? { line } : {}),
      },
      orderBy: { createdAt: 'desc' },
    })
    res.json(records)
  } catch (error) {
    next(error)
  }
})

const ngSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  partNumber: z.string().min(1),
  type: queueTypeSchema,
  shift: z.number().int().min(1).max(2),
  ng: z.number().int().nonnegative(),
  line: z.string().min(1),
})

router.post(
  '/ng',
  authenticate,
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = ngSchema.parse(req.body)
      const partNumber = body.partNumber.trim().toUpperCase()
      const part = await prisma.productionPart.findUnique({ where: { partNumber } })
      if (!part) return res.status(400).json({ message: 'Part number is not registered.' })

      const date = body.date ?? dateKey()
      const existing = await prisma.ngShiftRecord.findFirst({
        where: { date, partNumber, type: body.type, shift: body.shift, line: body.line },
      })
      const data = {
        date,
        partNumber,
        type: body.type,
        shift: body.shift,
        ng: body.ng,
        line: body.line,
        operator: req.user!.name,
        time: new Date().toTimeString().slice(0, 8),
        updatedAtEpoch: BigInt(Date.now()),
      }
      const record = existing
        ? await prisma.ngShiftRecord.update({ where: { id: existing.id }, data })
        : await prisma.ngShiftRecord.create({ data })

      res.json(record)
    } catch (error) {
      next(error)
    }
  },
)

/* Schedules */

router.get('/schedules', authenticate, async (req, res, next) => {
  try {
    const shift = typeof req.query.shift === 'string' ? Number(req.query.shift) : undefined
    const line = typeof req.query.line === 'string' && req.query.line !== 'all' ? req.query.line : undefined
    const items = await prisma.scheduleItem.findMany({
      where: {
        ...(shift ? { shift } : {}),
        ...(line ? { line } : {}),
      },
      orderBy: [{ shift: 'asc' }, { dueTime: 'asc' }],
    })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

const scheduleSchema = z.object({
  partNumber: z.string().min(1),
  model: z.string().min(1),
  target: z.number().int().nonnegative(),
  actual: z.number().int().nonnegative().optional(),
  status: z.string().optional(),
  shift: z.number().int().min(1).max(2),
  dueTime: z.string().min(1),
  line: z.string().min(1),
})

router.post(
  '/schedules',
  authenticate,
  requireRole('admin', 'leader'),
  async (req, res, next) => {
    try {
      const body = scheduleSchema.parse(req.body)
      const part = await prisma.productionPart.findUnique({
        where: { partNumber: body.partNumber.trim().toUpperCase() },
      })
      if (!part) return res.status(400).json({ message: 'Part number is not registered.' })
      const item = await prisma.scheduleItem.create({
        data: { ...body, partNumber: part.partNumber },
      })
      res.status(201).json(item)
    } catch (error) {
      next(error)
    }
  },
)

router.patch(
  '/schedules/:id',
  authenticate,
  requireRole('admin', 'leader'),
  async (req, res, next) => {
    try {
      const body = scheduleSchema.partial().parse(req.body)
      if (body.partNumber) {
        const partNumber = body.partNumber.trim().toUpperCase()
        const part = await prisma.productionPart.findUnique({ where: { partNumber } })
        if (!part) return res.status(400).json({ message: 'Part number is not registered.' })
        body.partNumber = partNumber
      }
      const item = await prisma.scheduleItem.update({
        where: { id: String(req.params.id) },
        data: body,
      })
      res.json(item)
    } catch (error) {
      next(error)
    }
  },
)

router.delete(
  '/schedules/:id',
  authenticate,
  requireRole('admin', 'leader'),
  async (req, res, next) => {
    try {
      await prisma.scheduleItem.delete({ where: { id: String(req.params.id) } })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

/* Collect plans */

router.get(
  '/collect-plans',
  authenticate,
  requireRole('admin', 'leader', 'management'),
  async (req, res, next) => {
    try {
      const rawDate = typeof req.query.collectDate === 'string' ? req.query.collectDate : undefined
      const collectDate = rawDate ? toDateOnly(rawDate) : null
      if (rawDate && !collectDate) {
        return res.status(422).json({ message: 'collectDate must be YYYY-MM-DD.' })
      }
      const rawShift = typeof req.query.collectShift === 'string' ? Number(req.query.collectShift) : undefined
      const line = typeof req.query.line === 'string' ? req.query.line.trim() : undefined
      const partNumber =
        typeof req.query.partNumber === 'string' ? req.query.partNumber.trim().toUpperCase() : undefined
      const plans = await prisma.collectPlan.findMany({
        where: {
          ...(collectDate ? { collectDate } : {}),
          ...(rawShift === 1 || rawShift === 2 ? { collectShift: rawShift } : {}),
          ...(line ? { line } : {}),
          ...(partNumber ? { partNumber } : {}),
        },
        orderBy: [{ collectDate: 'desc' }, { collectShift: 'asc' }, { line: 'asc' }, { partNumber: 'asc' }],
      })
      res.json(plans.map(toCollectPlanSummary))
    } catch (error) {
      next(error)
    }
  },
)

router.post(
  '/collect-plans/preview',
  authenticate,
  requireRole('admin', 'leader'),
  async (req, res, next) => {
    try {
      const body = collectPlanPreviewSchema.parse(req.body)
      res.json(await buildCollectPlanPreview(body))
    } catch (error) {
      next(error)
    }
  },
)

router.post(
  '/collect-plans',
  authenticate,
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = collectPlanCreateSchema.parse(req.body)
      const data = await buildCollectPlanCreateData(body, req.user!.id)
      const plan = await prisma.collectPlan.create({ data })
      res.status(201).json(toCollectPlanSummary(plan))
    } catch (error) {
      next(error)
    }
  },
)

router.patch(
  '/collect-plans/:id',
  authenticate,
  requireRole('admin', 'leader'),
  async (req, res, next) => {
    try {
      const body = collectPlanUpdateSchema.parse(req.body)
      const current = await prisma.collectPlan.findUnique({ where: { id: String(req.params.id) } })
      if (!current) return res.status(404).json({ message: 'Collect plan tidak ditemukan.' })
      const data = await buildCollectPlanUpdateData(current, body)
      const plan = await prisma.collectPlan.update({ where: { id: current.id }, data })
      res.json(toCollectPlanSummary(plan))
    } catch (error) {
      next(error)
    }
  },
)

router.delete(
  '/collect-plans/:id',
  authenticate,
  requireRole('admin', 'leader'),
  async (req, res, next) => {
    try {
      await prisma.collectPlan.delete({ where: { id: String(req.params.id) } })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

export default router
