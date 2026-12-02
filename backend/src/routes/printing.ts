import { Router } from 'express'
import { z, ZodError } from 'zod'
import { prisma } from '../lib/prisma.js'
import { PrintDeviceNotAllowedError, requirePrintDevice } from '../lib/printRegistration.js'
import { getPrintingSettings } from '../lib/printingSettings.js'
import { listWindowsPrinters, printTestPageToPrinter, spoolPngToPrinter } from '../lib/printSpool.js'
import { authenticate, requireRole } from '../middleware/auth.js'
import { printLimiter } from '../middleware/rateLimit.js'

const router = Router()

const spoolSchema = z.object({
  printerId: z.string(),
  pngBase64: z.string().min(100),
})

router.use(authenticate)

router.get('/windows-printers', requireRole('admin', 'leader'), async (_req, res, next) => {
  try {
    res.json(await listWindowsPrinters())
  } catch (error) {
    next(error)
  }
})

router.get('/printers', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader'), async (_req, res, next) => {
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

router.post('/spool', requireRole('operator_assy', 'operator_sub_assy', 'operator_both', 'leader'), printLimiter, async (req, res, next) => {
  try {
    const body = spoolSchema.parse(req.body)
    const device = await prisma.device.findUnique({ where: { id: body.printerId } })
    const printer = requirePrintDevice(device)
    const settings = await getPrintingSettings()
    await spoolPngToPrinter({
      printer,
      pngBase64: body.pngBase64,
      labelSize: settings.labelSize,
      copies: settings.copies,
      printMode: settings.printMode,
    })
    res.json({ ok: true })
  } catch (error) {
    if (error instanceof ZodError) return next(error)
    if (error instanceof PrintDeviceNotAllowedError) {
      return res.status(400).json({ message: error.message })
    }
    console.error('Failed to spool label', error)
    return res.status(502).json({ message: 'Gagal mencetak label' })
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
    console.error('Failed to send test print', error)
    return res.status(502).json({ message: 'Test print gagal dikirim ke printer.' })
  }
})

export default router
