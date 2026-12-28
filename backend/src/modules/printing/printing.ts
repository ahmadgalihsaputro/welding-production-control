import { Router } from 'express'
import { z, ZodError } from 'zod'
import { prisma } from '../../shared/prisma.js'
import { authorizePrint } from '../../shared/queueAccess.js'
import { getKanbanQuantity, getStoreLocation } from '../../shared/kanbanConfig.js'
import { PrintDeviceNotAllowedError, PrinterNotReadyError, requirePrintDevice } from './printRegistration.js'
import { getPrintingSettings } from '../../shared/printingSettings.js'
import { listWindowsPrinters, printTestPageToPrinter, spoolPngToPrinter } from './printSpool.js'
import { publishQueueEvent, queueEventCategory } from '../../shared/scanEvents.js'
import { failQueuePrintBeforeSpool, finalizeQueuePrint } from './queuePrint.js'
import { PrintRecoveryError, recoverQueuePrint, type PrintRecoveryAction } from './printRecovery.js'
import { authenticate, requireRole, type AuthenticatedRequest } from '../../middleware/auth.js'
import { printLimiter } from '../../middleware/rateLimit.js'

const router = Router()

const spoolSchema = z.object({
  printerId: z.string(),
  pngBase64: z.string().min(100),
  queueItemId: z.string().optional(),
  requestId: z.string().uuid().optional(),
  queueItemQuantity: z.number().int().positive().optional(),
}).superRefine((body, ctx) => {
  const queuePrintFields = [body.queueItemId, body.requestId, body.queueItemQuantity]
  if (queuePrintFields.some(Boolean) && !queuePrintFields.every(Boolean)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Queue printing requires queueItemId, requestId, and queueItemQuantity together.',
    })
  }
})

router.use(authenticate)

router.get('/windows-printers', requireRole('admin', 'leader'), async (_req, res, next) => {
  try {
    res.json(await listWindowsPrinters())
  } catch (error) {
    next(error)
  }
})

router.get('/printers', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'), async (_req, res, next) => {
  try {
    const printers = await prisma.device.findMany({
      where: { type: 'Printer', status: 'online', windowsPrinterName: { not: null } },
      select: { id: true, name: true, windowsPrinterName: true },
      orderBy: { name: 'asc' },
    })
    res.json(printers)
  } catch (error) {
    next(error)
  }
})

router.post('/spool', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin'), printLimiter, async (req: AuthenticatedRequest, res, next) => {
  let queueItem: Awaited<ReturnType<typeof prisma.queueItem.findUnique>> = null
  let printJob: Awaited<ReturnType<typeof prisma.queuePrintJob.create>> | null = null
  try {
    const body = spoolSchema.parse(req.body)
    const device = await prisma.device.findUnique({ where: { id: body.printerId } })
    if (!device) return res.status(400).json({ message: 'Printer tidak terdaftar atau tidak online.' })
    const printer = requirePrintDevice(device)
    const settings = await getPrintingSettings()
    let labelQuantity = 0

    if (body.queueItemId && body.requestId && body.queueItemQuantity !== undefined) {
      const existing = await prisma.queuePrintJob.findUnique({
        where: { idempotencyKey: body.requestId },
      })
      if (existing) {
        if (
          existing.queueItemId !== body.queueItemId ||
          existing.printerId !== body.printerId ||
          existing.labelQuantity !== body.queueItemQuantity
        ) {
          return res.status(409).json({ message: 'Request ID sudah digunakan untuk data cetak yang berbeda.' })
        }
        if (existing.spoolStatus === 'spooled') {
          return res.json({ ok: true, duplicate: true, job: existing })
        }
        return res.status(409).json({
          message: existing.spoolStatus === 'sending' || existing.spoolStatus === 'unknown'
            ? 'Hasil spooler belum dapat dipastikan. Periksa printer sebelum mencoba lagi.'
            : 'Job cetak sebelumnya gagal. Gunakan percobaan baru untuk mencetak ulang.',
        })
      }

      queueItem = await prisma.queueItem.findUnique({ where: { id: body.queueItemId } })
      if (!queueItem || queueItem.status === 'complete') {
        return res.status(404).json({ message: 'Queue item tidak ditemukan atau sudah tidak aktif.' })
      }
      if (queueItem.archived) {
        return res.status(409).json({ message: 'Antrean sudah dibatalkan dan tidak dapat dicetak.' })
      }
      const authorization = authorizePrint(
        req.user!.role,
        queueItem,
        req.user!.areas,
        req.user!.effectiveShift,
        { partSkills: req.user!.partSkills, workAreas: req.user!.workAreas },
      )
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message })
      }
      if (queueItem.printStatus !== 'pending') {
        return res.status(409).json({ message: 'Kanban sedang dicetak atau sudah tercetak.' })
      }
      if (queueItem.targetShift !== 1 && queueItem.targetShift !== 2) {
        return res.status(400).json({ message: 'Antrean harus dialokasikan ke shift sebelum cetak.' })
      }

      const quantity = queueItem.productionDate ? queueItem.taken : await getKanbanQuantity(queueItem.partNumber, queueItem.model)
      if (!quantity) {
        return res.status(400).json({ message: `Jumlah Kanban untuk ${queueItem.partNumber} belum dikonfigurasi.` })
      }
      const storeLocation = await getStoreLocation(queueItem.partNumber, queueItem.model)
      if (!storeLocation) {
        return res.status(400).json({ message: `Store Location untuk ${queueItem.partNumber} belum dikonfigurasi.` })
      }
      const location = await prisma.inventoryLocation.findUnique({ where: { code: storeLocation } })
      if (!location || location.status !== 'active') {
        return res.status(400).json({ message: `Store Location ${storeLocation} tidak aktif.` })
      }
      const remainingQty = Math.max(queueItem.taken - queueItem.printedQty, 0)
      labelQuantity = Math.min(quantity, remainingQty)
      if (labelQuantity === 0 || body.queueItemQuantity !== labelQuantity) {
        return res.status(409).json({ message: 'Jumlah label berubah. Muat ulang antrean sebelum mencetak.' })
      }

      const reservation = await prisma.$transaction(async (tx) => {
        const claimed = await tx.queueItem.updateMany({
          where: {
            id: queueItem!.id,
            archived: false,
            status: { not: 'complete' },
            printStatus: 'pending',
            printedQty: queueItem!.printedQty,
          },
          data: { printStatus: 'printing' },
        })
        if (claimed.count !== 1) return null
        return tx.queuePrintJob.create({
          data: {
            queueItemId: queueItem!.id,
            partNumber: queueItem!.partNumber,
            model: queueItem!.model,
            type: queueItem!.type,
            line: queueItem!.line,
            targetShift: queueItem!.targetShift,
            printerId: device.id,
            printerName: printer,
            printedBy: req.user!.name,
            printedByUserId: req.user!.id,
            kanbanCount: 1,
            labelQuantity,
            idempotencyKey: body.requestId,
            spoolStatus: 'sending',
          },
        })
      })
      if (!reservation) {
        return res.status(409).json({ message: 'Kanban sudah diklaim oleh proses cetak lain.' })
      }
      printJob = reservation
    }

    await spoolPngToPrinter({
      printer,
      pngBase64: body.pngBase64,
      labelSize: settings.labelSize,
      copies: printJob ? 1 : settings.copies,
      printMode: printJob ? 'thermal_single' : settings.printMode,
    })

    if (!queueItem || !printJob) {
      return res.json({ ok: true })
    }

    try {
      const completed = await prisma.$transaction((tx) =>
        finalizeQueuePrint(tx, {
          queueItem: queueItem!,
          printJob: printJob!,
          labelQuantity,
          printer,
          user: { id: req.user!.id, name: req.user!.name },
        }),
      )
      publishQueueEvent({
        kind: 'printed',
        id: queueItem.id,
        queueType: queueEventCategory(queueItem.type),
        partNumber: queueItem.partNumber,
        line: queueItem.line,
        targetShift: queueItem.targetShift,
        targetDate: (queueItem.productionDate ?? queueItem.collectDate)?.toISOString().slice(0, 10) ?? null,
        at: completed.createdAt.toISOString(),
      })
      return res.json({ ok: true, job: completed })
    } catch (error) {
      console.error('Spooler accepted the Kanban but print finalization failed', error)
      try {
        await prisma.$transaction([
          prisma.queueItem.updateMany({
            where: { id: queueItem.id, printStatus: 'printing' },
            data: { printStatus: 'unknown' },
          }),
          prisma.queuePrintJob.update({
            where: { id: printJob.id },
            data: { spoolStatus: 'unknown', failureReason: 'Spooler accepted the job, but final status could not be confirmed.' },
          }),
        ])
      } catch (statusError) {
        console.error('Failed to mark uncertain queue print state', statusError)
      }
      return res.status(502).json({
        message: 'Windows Spooler mungkin telah menerima job, tetapi status antrean belum dapat dipastikan. Periksa printer sebelum mencoba lagi.',
      })
    }
  } catch (error) {
    if (error instanceof ZodError) return next(error)
    if (error instanceof PrintDeviceNotAllowedError) {
      return res.status(400).json({ message: error.message })
    }
    if (error instanceof PrinterNotReadyError) {
      if (printJob) {
        try {
          await prisma.$transaction((tx) =>
            failQueuePrintBeforeSpool(tx, { jobId: printJob!.id, reason: error.message }),
          )
        } catch (recordError) {
          console.error('Failed to record rejected spool job', recordError)
        }
      }
      return res.status(409).json({ message: error.message })
    }
    console.error('Failed to spool label', error)
    if (printJob && queueItem) {
      try {
        const reason = error instanceof Error ? error.message.slice(0, 500) : 'Spooler gagal mengirim job.'
        await prisma.$transaction(async (tx) => {
          const job = await tx.queuePrintJob.findUnique({ where: { id: printJob!.id } })
          if (!job || job.spoolStatus !== 'sending') return
          await tx.queuePrintJob.update({
            where: { id: job.id },
            data: { spoolStatus: 'unknown', failureReason: reason },
          })
          await tx.queueItem.updateMany({
            where: { id: job.queueItemId, printStatus: 'printing' },
            data: { printStatus: 'unknown' },
          })
          await tx.auditLog.create({
            data: {
              title: `Status cetak Kanban ${job.partNumber} belum pasti`,
              detail: `Queue Item ${job.queueItemId} · ${job.printerName} · ${reason} · Periksa printer sebelum mencoba lagi.`,
              type: job.type,
              line: job.line,
            },
          })
        })
      } catch (recordError) {
        console.error('Failed to record spool failure', recordError)
      }
    }
    return res.status(502).json({
      message: printJob
        ? 'Windows Spooler tidak memastikan hasil job. Periksa printer sebelum mencoba lagi; item ditahan untuk mencegah cetak ganda.'
        : 'Gagal menyiapkan cetak label.',
    })
  }
})

const recoverySchema = z.object({
  queueItemId: z.string().min(1),
  action: z.enum(['mark-failed', 'confirm-printed']),
  reason: z.string().trim().min(5, 'Alasan pemulihan wajib diisi minimal 5 karakter.').max(500),
})

router.post('/print/recover', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = recoverySchema.parse(req.body)
    const item = await prisma.queueItem.findUnique({ where: { id: body.queueItemId } })
    if (!item) return res.status(404).json({ message: 'Queue item tidak ditemukan.' })
    const jobs = await prisma.queuePrintJob.findMany({
      where: { queueItemId: item.id },
      select: { id: true, spoolStatus: true },
    })
    const recovered = await prisma.$transaction((tx) =>
      recoverQueuePrint(tx, {
        action: body.action as PrintRecoveryAction,
        item,
        jobs,
        reason: body.reason,
        user: { id: req.user!.id, name: req.user!.name },
      }),
    )
    publishQueueEvent({
      kind: body.action === 'confirm-printed' ? 'printed' : 'updated',
      id: item.id,
      queueType: queueEventCategory(item.type),
      partNumber: item.partNumber,
      line: item.line,
      targetShift: item.targetShift,
      targetDate: (item.productionDate ?? item.collectDate)?.toISOString().slice(0, 10) ?? null,
      at: new Date().toISOString(),
    })
    res.json({ ok: true, item: recovered })
  } catch (error) {
    if (error instanceof PrintRecoveryError) {
      return res.status(error.status).json({ message: error.message })
    }
    if (error instanceof ZodError) return next(error)
    next(error)
  }
})

const testPrintSchema = z.object({ deviceId: z.string().min(1) })

router.post('/test-print', requireRole('admin', 'leader'), printLimiter, async (req, res, next) => {
  try {
    const body = testPrintSchema.parse(req.body)
    const device = await prisma.device.findUnique({ where: { id: body.deviceId } })
    const printer = requirePrintDevice(device)
    await printTestPageToPrinter(printer)
    res.json({ ok: true, printer })
  } catch (error) {
    if (error instanceof ZodError) return next(error)
    if (error instanceof PrintDeviceNotAllowedError) {
      return res.status(400).json({ message: error.message })
    }
    if (error instanceof PrinterNotReadyError) {
      return res.status(409).json({ message: error.message })
    }
    console.error('Failed to send test print', error)
    return res.status(502).json({ message: 'Test print gagal dikirim ke printer.' })
  }
})

export default router
