import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { authenticate, requireRole, type AuthenticatedRequest } from '../middleware/auth.js'
import {
  createProductionScanRequest,
  createSupplierQueueRequest,
  deriveHidIdempotencyKey,
  resolveKanbanScanCode,
  scopedIdempotencyKey,
  splitScanCode,
} from '../lib/scan.js'
import { authorizeScanRole, scanRoles } from '../lib/scanAccess.js'
import { scanLimiter } from '../middleware/rateLimit.js'

const router = Router()

const scanSchema = z.object({
  code: z.string().min(1),
  pairingCode: z.string().min(1).optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
})

// Daftar scanner hanya untuk UI input manual yang sudah login, bukan untuk scanner.
router.get('/devices', authenticate, async (_req, res, next) => {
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
  authenticate,
  requireRole(...scanRoles),
  async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = scanSchema.parse(req.body)
    const scanned = splitScanCode(body.code)
    const pairingCode = scanned.deviceCode ?? body.pairingCode
    if (!pairingCode) {
      return res.status(403).json({
        message: 'Scan ditolak: kode pairing scanner wajib ada pada prefix barcode atau pilih scanner.',
      })
    }

    // Pairing code adalah kredensial scanner: jangan cocokkan id/nama dan jangan aktifkan device otomatis.
    const device = await prisma.device.findFirst({
      where: { type: 'Scanner', pairingCode, status: 'online' },
    })
    if (!device) {
      return res.status(403).json({
        message: `Scanner ${pairingCode} belum terdaftar atau tidak online di Device Management.`,
      })
    }
    await prisma.device.update({
      where: { id: device.id },
      data: { lastSeen: new Date() },
    })

    const actor = { name: req.user!.name }
    const resolved = await resolveKanbanScanCode(scanned.code)
    if (resolved.error) {
      return res.status(409).json({ message: resolved.error })
    }
    const partType = resolved.partType
    const authorization = authorizeScanRole(req.user!.role, partType)
    if (!authorization.ok) {
      return res.status(authorization.status).json({ message: authorization.message })
    }
    if (partType) {
      const result = await createProductionScanRequest(resolved.code, actor)
      if (!result.ok) return res.status(result.status).json({ message: result.message })
      return res.status(201).json({
        destination: partType === 'Assy' ? 'assy' : 'sub-assy',
        device: device.name,
        request: result.value,
      })
    }

    const headerKey = req.header('Idempotency-Key')
    if (headerKey !== undefined && (headerKey.length < 8 || headerKey.length > 128)) {
      return res.status(400).json({ message: 'Idempotency-Key harus 8-128 karakter.' })
    }
    const providedKey = body.idempotencyKey ?? headerKey
    const supplierKey = providedKey ?? deriveHidIdempotencyKey({
      actorId: req.user!.id,
      pairingCode: device.pairingCode,
      code: scanned.code,
      now: Date.now(),
    })
    const idempotencyKey = scopedIdempotencyKey(req.user!, scanned.code, supplierKey)
    const result = await createSupplierQueueRequest(scanned.code, actor, undefined, idempotencyKey)
    if (!result.ok) return res.status(result.status).json({ message: result.message })
    res.status(201).json({ destination: 'supplier', device: device.name, request: result.value })
  } catch (error) {
    next(error)
  }
  },
)

export default router
