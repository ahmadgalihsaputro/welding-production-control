import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { authenticate, requireRole, type AuthenticatedRequest } from '../middleware/auth.js'
import { authenticateScan, type ScanRequest } from '../middleware/scanAuth.js'
import { processScanRequest } from '../lib/scanProcess.js'
import { scanLimiter } from '../middleware/rateLimit.js'

const router = Router()

const scanSchema = z.object({
  code: z.string().min(1),
  pairingCode: z.string().min(1).optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
})

// Daftar scanner hanya untuk UI input manual yang sudah login, bukan untuk scanner.
router.get('/devices', authenticate, requireRole('leader', 'admin'), async (_req, res, next) => {
  try {
    const devices = await prisma.device.findMany({
      where: { type: 'Scanner', status: 'online', pairingCode: { not: null } },
      select: { name: true, location: true, pairingCode: true },
      orderBy: { name: 'asc' },
    })
    res.json(devices)
  } catch (error) {
    next(error)
  }
})

router.get('/pending', async (_req, res, next) => {
  try {
    const [assy, subAssy, supplier] = await Promise.all([
      prisma.productionRequest.count({ where: { type: 'Assy', status: 'pending' } }),
      prisma.productionRequest.count({ where: { type: 'Sub_Assy', status: 'pending' } }),
      prisma.materialRequest.count({
        where: { kind: 'receiving', destination: 'Supplier', status: 'waiting' },
      }),
    ])
    res.json({ assy, subAssy, supplier })
  } catch (error) {
    next(error)
  }
})

router.post(
  '/',
  scanLimiter,
  authenticateScan,
  async (req: ScanRequest, res, next) => {
    try {
      const body = scanSchema.parse(req.body)
      const outcome = await processScanRequest({
        principal: req.scanPrincipal!,
        pairingCode: req.scanPairingCode!,
        rawCode: body.code,
        source: req.scanPrincipal!.source,
        idempotencyKey: body.idempotencyKey ?? req.header('Idempotency-Key'),
        deviceName: req.scanDeviceName ?? req.scanPrincipal!.name,
        now: Date.now(),
      })
      if (!outcome.ok) {
        return res.status(outcome.status).json({ message: outcome.message })
      }
      return res.status(outcome.status).json({
        destination: outcome.destination,
        device: outcome.device,
        request: outcome.request,
      })
    } catch (error) {
      next(error)
    }
  },
)

export default router
