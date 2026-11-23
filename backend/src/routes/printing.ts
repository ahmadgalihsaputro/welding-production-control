import { Router } from 'express'
import { z, ZodError } from 'zod'
import { PrinterNotAllowedError, spoolPngToPrinter } from '../lib/printSpool.js'
import { authenticate } from '../middleware/auth.js'

const router = Router()

const spoolSchema = z.object({
  printer: z.string(),
  pngBase64: z.string().min(100),
})

router.use(authenticate)

router.post('/spool', async (req, res, next) => {
  try {
    const body = spoolSchema.parse(req.body)
    await spoolPngToPrinter(body)
    res.json({ ok: true })
  } catch (error) {
    if (error instanceof ZodError) return next(error)
    if (error instanceof PrinterNotAllowedError) {
      return res.status(400).json({ message: 'Printer tidak diizinkan' })
    }
    console.error('Failed to spool label', error)
    return res.status(502).json({ message: 'Gagal mencetak label' })
  }
})

export default router
