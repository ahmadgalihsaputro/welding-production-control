import { Router } from 'express'
import { z } from 'zod'
import { authenticate, requireRole, type AuthenticatedRequest } from '../../middleware/auth.js'
import { prisma } from '../../shared/prisma.js'
import { createProductionScanRequest } from '../../shared/scan.js'
import { publishScanEvent, publishQueueEvent, queueEventCategory } from '../../shared/scanEvents.js'
import {
  authorizePrint,
  authorizeQueueMutation,
  operatorQueueWhere,
  robotGQueueScheduleState,
  visibleQueueItems,
} from '../../shared/queueAccess.js'
import { QUEUE_NUMBER_LOCK_SQL, queueOrderPhases } from '../../shared/queue.js'
import { queueCancelBlockReason, queueRestoreBlockReason } from './queueLifecycle.js'
import { authorizeScanCode, scanRoles } from '../../shared/scanAccess.js'
import { jakartaDateKey } from '../../shared/userShift.js'
import { getKanbanQuantity, getStoreLocation } from '../../shared/kanbanConfig.js'
import {
  buildCollectPlanCreateData,
  buildCollectPlanPreview,
  buildCollectPlanUpdateData,
  collectPlanCreateSchema,
  collectPlanPreviewSchema,
  collectPlanUpdateSchema,
  toCollectPlanSummary,
  toDateOnly,
} from './collectPlan.js'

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
        archived: false,
        ...(type ? { type } : {}),
        ...(line ? { line } : {}),
        ...(targetShift ? { targetShift } : {}),
        ...(status ? { status: status as 'waiting' | 'running' | 'complete' } : { status: { not: 'complete' } }),
        printStatus: { not: 'printed' },
        ...operatorQueueWhere(req.user!.role, req.user!.areas),
      },
      include: {
        weeklyPlanReleaseSlot: {
          select: { planDay: { select: { line: { select: { plan: { select: { planNumber: true } } } } } } },
        },
      },
      orderBy: { no: 'asc' },
    })
    const now = new Date()
    const visible = visibleQueueItems(req.user!.role, items, req.user!.areas, {
      effectiveShift: req.user!.effectiveShift,
      partSkills: req.user!.partSkills,
      workAreas: req.user!.workAreas,
      now,
    })
    const configResults = await Promise.all(
      visible.filter((item) => !item.productionDate).map(async (item) => ({
        key: `${item.partNumber}:${item.model}`,
        quantity: await getKanbanQuantity(item.partNumber, item.model),
      })),
    )
    const kanbanQuantities = new Map(configResults.map((r) => [r.key, r.quantity]))
    res.json(visible.map(({ weeklyPlanReleaseSlot, ...item }) => ({
      ...item,
      weeklyPlanNumber: weeklyPlanReleaseSlot?.planDay.line.plan.planNumber ?? null,
      kanbanQuantity: item.productionDate ? item.taken : kanbanQuantities.get(`${item.partNumber}:${item.model}`) ?? null,
      scheduleState: robotGQueueScheduleState(item, now),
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
  productionDate: Date | null
  taken: number
  printedQty: number
  printedKanbans: number
}) {
  const part = await prisma.productionPart.findUnique({ where: { partNumber: item.partNumber } })
  if (!part) return { error: `Part ${item.partNumber} tidak terdaftar di Master Data.` } as const
  const kanbanConfig = await prisma.kanbanPartConfig.findUnique({
    where: { partNumber_model: { partNumber: item.partNumber, model: item.model } },
  })
  const quantity = item.productionDate
    ? item.taken
    : kanbanConfig?.quantity ?? (await getKanbanQuantity(item.partNumber, item.model))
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
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const item = await prisma.queueItem.findUnique({ where: { id: String(req.params.id) } })
      if (!item || item.status === 'complete' || item.printStatus !== 'pending') {
        return res.status(404).json({ message: 'Queue item not found.' })
      }
      const authorization = authorizePrint(
        req.user!.role,
        item,
        req.user!.areas,
        req.user!.effectiveShift,
        { partSkills: req.user!.partSkills, workAreas: req.user!.workAreas },
      )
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
      const authorization = authorizeQueueMutation(req.user!.role, existing, req.user!.areas, fields, {
        effectiveShift: req.user!.effectiveShift,
        partSkills: req.user!.partSkills,
        workAreas: req.user!.workAreas,
        nextStatus: body.status,
      })
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message })
      }
      if (body.status !== undefined) {
        const updated = await prisma.queueItem.updateMany({
          where: { id: existing.id, status: existing.status, archived: false },
          data: body,
        })
        if (updated.count !== 1) {
          return res.status(409).json({ message: 'Status antrean berubah. Muat ulang antrean dan coba lagi.' })
        }
        const item = await prisma.queueItem.findUnique({ where: { id: existing.id } })
        if (!item) return res.status(409).json({ message: 'Queue item no longer exists.' })
        return res.json(item)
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
      const found = await prisma.queueItem.findMany({ where: { id: { in: ids }, archived: false } })
      if (found.length !== ids.length) {
        return res.status(400).json({ message: 'One or more queue items were not found.' })
      }
      const visible = visibleQueueItems(req.user!.role, found, req.user!.areas, {
        effectiveShift: req.user!.effectiveShift,
        partSkills: req.user!.partSkills,
        workAreas: req.user!.workAreas,
        now: new Date(),
      })
      if (visible.length !== ids.length) {
        return res.status(403).json({ message: 'Kanban di luar area kerja tidak dapat diurutkan.' })
      }
      const phases = queueOrderPhases(ids)
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(QUEUE_NUMBER_LOCK_SQL)
        for (const step of phases.temporary) {
          await tx.queueItem.update({ where: { id: step.id }, data: { no: step.no } })
        }
        for (const step of phases.final) {
          await tx.queueItem.update({ where: { id: step.id }, data: { no: step.no } })
        }
      })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

router.patch(
  '/queue/:id/cancel',
  authenticate,
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const item = await prisma.queueItem.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!item) return res.status(404).json({ message: 'Queue item not found.' })
      const unresolvedJob = await prisma.queuePrintJob.findFirst({
        where: { queueItemId: item.id, spoolStatus: { in: ['sending', 'unknown'] } },
      })
      if (unresolvedJob) {
        return res.status(409).json({
          message: 'Status cetak antrean belum pasti. Periksa printer dan selesaikan status cetak sebelum membatalkan.',
        })
      }
      const blocked = queueCancelBlockReason(item)
      if (blocked) return res.status(409).json({ message: blocked })

      // Conditional state transition: print claim and cancel race on the same row.
      const cancelled = await prisma.$transaction(async (tx) => {
        const updated = await tx.queueItem.updateMany({
          where: {
            id: item.id,
            archived: false,
            status: { not: 'complete' },
            printStatus: 'pending',
            printedQty: 0,
          },
          data: {
            archived: true,
            archivedAt: new Date(),
            archivedBy: req.user!.name,
          },
        })
        if (updated.count !== 1) return false
        await tx.auditLog.create({
          data: {
            title: `Antrean ${item.partNumber} dibatalkan`,
            detail: `Queue Item ${item.id} · ${req.user!.name} · Store Out scan tidak dibalik otomatis; rekonsiliasi stok manual bila material dikembalikan.`,
            type: item.type,
            line: item.line,
            process: item.process,
          },
        })
        return true
      })

      if (!cancelled) {
        const latest = await prisma.queueItem.findUnique({ where: { id: item.id } })
        const reason = latest ? queueCancelBlockReason(latest) : 'Antrean berubah saat dibatalkan.'
        return res.status(409).json({
          message: reason ?? 'Antrean berubah saat dibatalkan. Muat ulang antrean dan coba lagi.',
        })
      }
      res.json({ ok: true, stockReversed: false })
    } catch (error) {
      next(error)
    }
  },
)

router.patch(
  '/queue/:id/restore',
  authenticate,
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const item = await prisma.queueItem.findUnique({
        where: { id: String(req.params.id) },
      })
      if (!item) return res.status(404).json({ message: 'Queue item not found.' })
      const pickup = item.kanbanId
        ? await prisma.ledgerEntry.findFirst({
            where: { type: 'Collect Pickup', reference: `SCAN:${item.kanbanId}` },
            orderBy: { time: 'asc' },
          })
        : null
      const reversedPickup = pickup
        ? await prisma.ledgerEntry.findFirst({ where: { reference: `REVERSAL:${pickup.id}` } })
        : null
      const restoreBlock = queueRestoreBlockReason(item, Boolean(reversedPickup))
      if (restoreBlock) {
        return res.status(item.archived ? 409 : 400).json({ message: restoreBlock })
      }
      const restored = await prisma.$transaction(async (tx) => {
        const updated = await tx.queueItem.updateMany({
          where: { id: item.id, archived: true },
          data: {
            archived: false,
            archivedAt: null,
            archivedBy: null,
          },
        })
        if (updated.count !== 1) return false
        await tx.auditLog.create({
          data: {
            title: `Antrean ${item.partNumber} dipulihkan`,
            detail: `Queue Item ${item.id} · dipulihkan oleh ${req.user!.name}`,
            type: item.type,
            line: item.line,
            process: item.process,
          },
        })
        return true
      })
      if (!restored) {
        return res.status(409).json({ message: 'Status antrean berubah. Muat ulang antrean dan coba lagi.' })
      }
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },
)

router.post(
  '/queue/print-kanbans',
  authenticate,
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),
  (_req, res) => {
    res.status(410).json({ message: 'Route cetak lama dinonaktifkan. Gunakan cetak label melalui Windows Spooler.' })
  },
)

router.post(
  '/queue/:id/print',
  authenticate,
  requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'),
  (_req, res) => {
    res.status(410).json({ message: 'Route cetak produksi lama dinonaktifkan. Gunakan cetak label melalui Windows Spooler.' })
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
