import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { authenticate, requireRole, type AuthenticatedRequest } from '../middleware/auth.js'
import { authenticateScan, type ScanRequest } from '../middleware/scanAuth.js'
import { processScanRequest } from '../lib/scanProcess.js'
import { scanLimiter } from '../middleware/rateLimit.js'
import { encodeSseFrame, scanEventBus, type ScanEvent } from '../lib/scanEvents.js'
import { getScanPendingCounts, getScanSnapshot } from '../lib/scanPending.js'

const router = Router()

const scanSchema = z.object({
  code: z.string().min(1),
  source: z.enum(['hid']).optional(),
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

router.get('/events', authenticate, async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const buffered: ScanEvent[] = []
  let snapshotSent = false
  // Subscribe into the buffer before awaiting the snapshot so no event is missed.
  const unsubscribe = scanEventBus.subscribe((event) => {
    if (snapshotSent) {
      res.write(encodeSseFrame('scan', event))
    } else {
      buffered.push(event)
    }
  })

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n')
    } catch {
      clearInterval(heartbeat)
      unsubscribe()
    }
  }, 25_000)

  req.on('close', () => {
    clearInterval(heartbeat)
    unsubscribe()
  })

  try {
    const snapshot = await getScanSnapshot()
    res.write(encodeSseFrame('snapshot', snapshot))
    for (const event of buffered) {
      res.write(encodeSseFrame('scan', event))
    }
    buffered.length = 0
    snapshotSent = true
  } catch {
    // SSE headers are already sent; emit a generic error frame, leak nothing.
    res.write(encodeSseFrame('error', { message: 'Snapshot tidak tersedia.' }))
    res.end()
  }
})

router.get('/pending', async (_req, res, next) => {
  try {
    res.json(await getScanPendingCounts())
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
        pairingCode: req.scanPairingCode,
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
