import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../shared/prisma.js'
import { authenticate, requireRole, type AuthenticatedRequest } from '../../middleware/auth.js'
import { authenticateScan, type ScanRequest } from '../../middleware/scanAuth.js'
import { processScanRequest } from './scanProcess.js'
import { scanLimiter } from '../../middleware/rateLimit.js'
import {
  canReceiveQueueEvent,
  canReceiveScanEvent,
  encodeSseFrame,
  queueEventBus,
  scanEventBus,
  type QueueEvent,
  type ScanEvent,
} from '../../shared/scanEvents.js'
import { getScanPendingCounts, getScanSnapshot, type ScanQueueScope } from './scanPending.js'
import { operatorQueueWhere } from '../../shared/queueAccess.js'

const router = Router()

/** Operators get an area filter; monitors keep the existing cross-area view. */
function scanQueueScope(user: AuthenticatedRequest['user']): ScanQueueScope {
  if (!user) return { id: { in: [] } }
  if (user.role === 'admin' || user.role === 'leader' || user.role === 'management') return null
  return operatorQueueWhere(user.role, user.areas)
}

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

router.get('/events', authenticate, async (req: AuthenticatedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const user = req.user!
  type Buffered = { name: 'scan'; data: ScanEvent } | { name: 'queue'; data: QueueEvent }
  const buffered: Buffered[] = []
  let snapshotSent = false
  // Subscribe into the buffer before awaiting the snapshot so no event is missed.
  const unsubscribeScan = scanEventBus.subscribe((event) => {
    if (!canReceiveScanEvent(user.role)) return
    if (snapshotSent) res.write(encodeSseFrame('scan', event))
    else buffered.push({ name: 'scan', data: event })
  })
  const unsubscribeQueue = queueEventBus.subscribe((event) => {
    if (!canReceiveQueueEvent(user, event)) return
    if (snapshotSent) res.write(encodeSseFrame('queue', event))
    else buffered.push({ name: 'queue', data: event })
  })

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n')
    } catch {
      clearInterval(heartbeat)
      unsubscribeScan()
      unsubscribeQueue()
    }
  }, 25_000)

  req.on('close', () => {
    clearInterval(heartbeat)
    unsubscribeScan()
    unsubscribeQueue()
  })

  try {
    const snapshot = await getScanSnapshot(prisma, scanQueueScope(user))
    res.write(encodeSseFrame('snapshot', snapshot))
    for (const frame of buffered) {
      res.write(encodeSseFrame(frame.name, frame.data))
    }
    buffered.length = 0
    res.write(encodeSseFrame('ready', { at: new Date().toISOString() }))
    snapshotSent = true
  } catch {
    // SSE headers are already sent; emit a generic error frame, leak nothing.
    res.write(encodeSseFrame('error', { message: 'Snapshot tidak tersedia.' }))
    res.end()
  }
})

router.get('/pending', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json(await getScanPendingCounts(prisma, scanQueueScope(req.user)))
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
