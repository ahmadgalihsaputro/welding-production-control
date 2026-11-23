import { Router } from 'express'
import { z, ZodError } from 'zod'
import { spoolPngToPrinter } from '../lib/printSpool.js'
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
    const message = error instanceof Error ? error.message : String(error)
    res.status(502).json({ message: `Gagal mencetak label: ${message}` })
  }
})

export default router
