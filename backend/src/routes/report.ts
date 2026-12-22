import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../shared/prisma.js'
import { reverseLedgerTransaction, LedgerReversalError } from '../lib/ledgerReversal.js'
import { buildMaterialUsage } from '../lib/reportUsage.js'
import { authenticate, type AuthenticatedRequest, requireRole } from '../middleware/auth.js'

const router = Router()

router.use(authenticate)

function dateFilter(from?: string, to?: string) {
  const gte = from ? new Date(from) : undefined
  const lte = to ? new Date(to) : undefined
  if (!gte && !lte) return undefined
  return {
    ...(gte && !Number.isNaN(gte.getTime()) ? { gte } : {}),
    ...(lte && !Number.isNaN(lte.getTime()) ? { lte } : {}),
  }
}

router.get('/audit', requireRole('admin', 'management', 'leader'), async (_req, res, next) => {
  try {
    const items = await prisma.auditLog.findMany({ orderBy: { time: 'desc' }, take: 200 })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

router.get('/production', async (req, res, next) => {
  try {
    const { from, to, line, partNumber } = req.query
    const items = await prisma.productionShiftRecord.findMany({
      where: {
        ...(typeof from === 'string' || typeof to === 'string'
          ? { date: { ...(typeof from === 'string' ? { gte: from } : {}), ...(typeof to === 'string' ? { lte: to } : {}) } }
          : {}),
        ...(typeof line === 'string' ? { line } : {}),
        ...(typeof partNumber === 'string' ? { partNumber: partNumber.toUpperCase() } : {}),
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    })
    res.json({
      records: items,
      summary: {
        ok: items.reduce((sum, item) => sum + item.ok, 0),
        ng: items.reduce((sum, item) => sum + item.ng, 0),
      },
    })
  } catch (error) {
    next(error)
  }
})

router.get('/ng', async (req, res, next) => {
  try {
    const { from, to, line } = req.query
    const items = await prisma.ngShiftRecord.findMany({
      where: {
        ...(typeof from === 'string' || typeof to === 'string'
          ? { date: { ...(typeof from === 'string' ? { gte: from } : {}), ...(typeof to === 'string' ? { lte: to } : {}) } }
          : {}),
        ...(typeof line === 'string' ? { line } : {}),
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    })
    const totals = new Map<string, number>()
    for (const item of items) {
      totals.set(item.partNumber, (totals.get(item.partNumber) ?? 0) + item.ng)
    }
    res.json({
      records: items,
      pareto: Array.from(totals.entries())
        .map(([partNumber, ng]) => ({ partNumber, ng }))
        .sort((a, b) => b.ng - a.ng),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/completed-boxes', async (req, res, next) => {
  try {
    const { line, partNumber } = req.query
    const items = await prisma.completedBox.findMany({
      where: {
        ...(typeof line === 'string' ? { line } : {}),
        ...(typeof partNumber === 'string' ? { partNumber: partNumber.toUpperCase() } : {}),
      },
      orderBy: { completedAt: 'desc' },
      take: 500,
    })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

router.get('/inventory', async (_req, res, next) => {
  try {
    const items = await prisma.stockItem.findMany({ orderBy: { partNumber: 'asc' } })
    const byCategory = new Map<string, { parts: number; store: number }>()
    for (const item of items) {
      const current = byCategory.get(item.category) ?? { parts: 0, store: 0 }
      current.parts += 1
      current.store += item.store
      byCategory.set(item.category, current)
    }
    res.json({
      items,
      summary: {
        totalParts: items.length,
        totalStore: items.reduce((sum, item) => sum + item.store, 0),
        low: items.filter((item) => item.status === 'low').length,
        empty: items.filter((item) => item.status === 'empty').length,
        byCategory: Array.from(byCategory.entries()).map(([category, value]) => ({
          category,
          ...value,
        })),
      },
    })
  } catch (error) {
    next(error)
  }
})

router.get('/material-usage', async (req, res, next) => {
  try {
    const from = typeof req.query.from === 'string' ? req.query.from : undefined
    const to = typeof req.query.to === 'string' ? req.query.to : undefined
    const time = dateFilter(from, to)
    const dateRange =
      from || to
        ? {
            ...(from && !Number.isNaN(new Date(from).getTime()) ? { gte: new Date(from) } : {}),
            ...(to && !Number.isNaN(new Date(to).getTime()) ? { lte: new Date(to) } : {}),
          }
        : undefined
    const [ledger, plans, requests] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where: {
          ...(time ? { time } : {}),
          type: { in: ['Collect Pickup', 'Return Accepted', 'Reversal'] },
        },
        select: { partNumber: true, type: true, qty: true, reference: true },
      }),
      prisma.collectPlan.groupBy({
        by: ['partNumber'],
        where: dateRange ? { collectDate: dateRange } : undefined,
        _sum: { planPcs: true },
      }),
      prisma.materialRequest.findMany({
        where: time ? { createdAt: time } : undefined,
        select: { partNumber: true, boxes: true, pcsPerBox: true },
      }),
    ])
    const reversalIds = ledger
      .filter((entry) => entry.type === 'Reversal' && entry.reference?.startsWith('REVERSAL:'))
      .map((entry) => entry.reference!.slice('REVERSAL:'.length))
    const originals = reversalIds.length
      ? await prisma.ledgerEntry.findMany({
          where: { id: { in: reversalIds } },
          select: { id: true, type: true },
        })
      : []
    const originalTypeById = new Map(originals.map((entry) => [entry.id, entry.type]))
    res.json(
      buildMaterialUsage(
        ledger.map((entry) => ({
          partNumber: entry.partNumber,
          type: entry.type,
          qty: entry.qty,
          originalType:
            entry.type === 'Reversal' && entry.reference?.startsWith('REVERSAL:')
              ? originalTypeById.get(entry.reference.slice('REVERSAL:'.length))
              : undefined,
        })),
        plans.map((plan) => ({ partNumber: plan.partNumber, pcs: plan._sum.planPcs ?? 0 })),
        requests.map((request) => ({
          partNumber: request.partNumber,
          pcs: request.boxes * request.pcsPerBox,
        })),
      ),
    )
  } catch (error) {
    next(error)
  }
})

router.get('/transactions', async (req, res, next) => {
  try {
    const time = dateFilter(
      typeof req.query.from === 'string' ? req.query.from : undefined,
      typeof req.query.to === 'string' ? req.query.to : undefined,
    )
    const type = typeof req.query.type === 'string' ? req.query.type : undefined
    const partNumber = typeof req.query.partNumber === 'string' ? req.query.partNumber.toUpperCase() : undefined
    const items = await prisma.ledgerEntry.findMany({
      where: {
        ...(time ? { time } : {}),
        ...(type ? { type } : {}),
        ...(partNumber ? { partNumber } : {}),
      },
      orderBy: { time: 'desc' },
      take: 500,
    })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

const reversalSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan koreksi wajib diisi minimal 3 karakter.').max(500),
})

router.post('/transactions/:id/reverse', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = reversalSchema.parse(req.body)
    const result = await reverseLedgerTransaction(
      prisma,
      String(req.params.id),
      req.user!.name,
      body.reason,
    )
    res.json(result)
  } catch (error) {
    if (error instanceof LedgerReversalError) {
      return res.status(error.status).json({ message: error.message })
    }
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.issues[0]?.message ?? 'Permintaan tidak valid.' })
    }
    next(error)
  }
})

// The old hard-delete path is gone; operational history must be corrected by reversal.
router.delete('/transactions/:id', requireRole('admin'), (_req, res) => {
  res.status(410).json({
    message: 'Hapus transaksi permanen sudah dinonaktifkan. Gunakan koreksi reversal.',
  })
})

export default router
