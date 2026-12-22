import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../shared/prisma.js'
import { authenticate, type AuthenticatedRequest, requireRole } from '../../middleware/auth.js'
import {
  adjustmentSignature,
  applyStockMovement,
  isSameAdjustmentOperation,
  stockStatus,
} from '../../shared/stock.js'
import { jakartaDateKey } from '../../shared/userShift.js'

const router = Router()

router.use(authenticate)

router.get('/stock', async (req, res, next) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const location = typeof req.query.location === 'string' ? req.query.location : undefined
    const items = await prisma.stockItem.findMany({
      where: {
        ...(category ? { category } : {}),
        ...(status ? { status: status as 'safe' | 'low' | 'full' | 'empty' } : {}),
        ...(location ? { location } : {}),
      },
      orderBy: { partNumber: 'asc' },
    })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

router.get('/overview', async (_req, res, next) => {
  try {
    const [items, bufferCount, ledgerToday] = await Promise.all([
      prisma.stockItem.findMany(),
      prisma.bufferItem.count({ where: { status: 'pending' } }),
      prisma.ledgerEntry.count({
        where: { time: { gte: new Date(`${jakartaDateKey(new Date())}T00:00:00+07:00`) } },
      }),
    ])

    const categories = new Map<string, { parts: number; store: number; low: number; empty: number }>()
    for (const item of items) {
      const summary = categories.get(item.category) ?? { parts: 0, store: 0, low: 0, empty: 0 }
      summary.parts += 1
      summary.store += item.store
      if (item.status === 'low') summary.low += 1
      if (item.status === 'empty') summary.empty += 1
      categories.set(item.category, summary)
    }

    res.json({
      totalParts: items.length,
      totalStore: items.reduce((sum, item) => sum + item.store, 0),
      totalBuffer: items.reduce((sum, item) => sum + item.buffer, 0),
      low: items.filter((item) => item.status === 'low').length,
      empty: items.filter((item) => item.status === 'empty').length,
      full: items.filter((item) => item.status === 'full').length,
      bufferPending: bufferCount,
      ledgerToday,
      categories: Array.from(categories.entries()).map(([category, summary]) => ({
        category,
        ...summary,
      })),
    })
  } catch (error) {
    next(error)
  }
})

router.get('/stock/:partNumber', async (req, res, next) => {
  try {
    const item = await prisma.stockItem.findUnique({
      where: { partNumber: String(req.params.partNumber).toUpperCase() },
    })
    if (!item) return res.status(404).json({ message: 'Stock item not found.' })
    res.json(item)
  } catch (error) {
    next(error)
  }
})

router.get('/ledger', async (req, res, next) => {
  try {
    const partNumber = typeof req.query.partNumber === 'string' ? req.query.partNumber : undefined
    const type = typeof req.query.type === 'string' ? req.query.type : undefined
    const from = typeof req.query.from === 'string' ? new Date(req.query.from) : undefined
    const to = typeof req.query.to === 'string' ? new Date(req.query.to) : undefined
    const take = Math.min(Number(req.query.take) || 200, 1000)
    const items = await prisma.ledgerEntry.findMany({
      where: {
        ...(partNumber ? { partNumber: partNumber.toUpperCase() } : {}),
        ...(type ? { type } : {}),
        ...(from || to
          ? {
              time: {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {}),
              },
            }
          : {}),
      },
      orderBy: { time: 'desc' },
      take,
    })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

const adjustmentSchema = z
  .object({
    partNumber: z.string().min(1),
    newStore: z.number().int().nonnegative().optional(),
    qty: z.number().int().optional(),
    reason: z.string().min(1),
    location: z.string().optional(),
    idempotencyKey: z.string().optional(),
  })
  .refine((body) => body.newStore !== undefined || body.qty !== undefined, {
    message: 'Isi newStore atau qty.',
  })

router.post(
  '/adjustment',
  requireRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adjustmentSchema.parse(req.body)
      const partNumber = body.partNumber.trim().toUpperCase()
      const idempotencyKey = body.idempotencyKey?.trim()
      // Sidik jari operasi: target absolut atau delta eksplisit. Dipakai untuk membuktikan
      // bahwa key duplikat memang menunjuk operasi yang sama.
      const signature = adjustmentSignature(body)
      const result = await prisma.$transaction(async (tx) => {
        // Kunci baris dulu agar newStore dihitung dari stok yang tidak berubah saat transaksi lain masuk.
        const locked = await tx.$queryRaw<Array<{ store: number }>>`
          SELECT "store" FROM "StockItem" WHERE "partNumber" = ${partNumber} FOR UPDATE
        `
        if (!locked.length) return { kind: 'notFound' as const }

        // Cek idempotency di dalam transaksi setelah row lock, supaya request duplikat
        // yang masuk bersamaan tidak lolos dua-duanya.
        if (idempotencyKey) {
          const existing = await tx.auditLog.findFirst({
            where: { type: 'inventory', detail: { contains: `idem:${idempotencyKey}` } },
            select: { id: true, title: true, detail: true },
          })
          if (existing) {
            return {
              kind: 'duplicate' as const,
              sameOperation: isSameAdjustmentOperation(existing, partNumber, signature),
            }
          }
        }

        const currentStore = locked[0].store
        const delta = body.newStore !== undefined ? body.newStore - currentStore : body.qty!
        if (delta === 0) return { kind: 'noChange' as const }

        // Validasi: hasil akhir tidak boleh negatif
        if (currentStore + delta < 0) {
          return { kind: 'negative' as const, currentStore, delta }
        }

        const movement = await applyStockMovement(tx, {
          partNumber,
          delta,
          type: 'Adjustment',
          reference: body.reason,
          location: body.location,
          user: req.user!.name,
        })

        // Audit log menyimpan signature operasi + idempotency key untuk dedup yang bisa dibuktikan.
        const auditDetail = idempotencyKey
          ? `${delta > 0 ? '+' : ''}${delta} pcs · ${body.reason} · sig:${signature} · idem:${idempotencyKey}`
          : `${delta > 0 ? '+' : ''}${delta} pcs · ${body.reason}`
        await tx.auditLog.create({
          data: {
            title: `Stock adjustment ${partNumber}`,
            detail: auditDetail,
            type: 'inventory',
          },
        })
        return { kind: 'ok' as const, movement }
      })

      if (result.kind === 'duplicate') {
        return res.status(409).json(
          result.sameOperation
            ? {
                code: 'DUPLICATE_SAME_OPERATION',
                message: 'Operasi dengan idempotency key ini sudah tersimpan sebelumnya.',
              }
            : {
                code: 'IDEMPOTENCY_CONFLICT',
                message:
                  'Idempotency key sudah dipakai untuk operasi lain. Muat ulang data lalu ulangi dengan key baru.',
              },
        )
      }
      if (result.kind === 'notFound') {
        return res.status(404).json({ message: `Stock item ${partNumber} tidak ditemukan.` })
      }
      if (result.kind === 'noChange') {
        return res.status(400).json({ message: 'Tidak ada perubahan stok (fisik sama dengan sistem).' })
      }
      if (result.kind === 'negative') {
        return res.status(400).json({
          message: `Hasil adjustment akan membuat stok negatif (sekarang ${result.currentStore}, delta ${result.delta}).`,
        })
      }
      res.json(result.movement)
    } catch (error) {
      next(error)
    }
  },
)

router.get('/buffer', async (_req, res, next) => {
  try {
    const items = await prisma.bufferItem.findMany({ orderBy: { completedAt: 'desc' } })
    res.json(items)
  } catch (error) {
    next(error)
  }
})

const bufferSchema = z.object({
  partNumber: z.string().min(1),
  qty: z.number().int().positive(),
  kanban: z.string().min(1),
  operator: z.string().min(1).optional(),
})

router.post('/buffer', requireRole('admin', 'leader'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = bufferSchema.parse(req.body)
    const partNumber = body.partNumber.trim().toUpperCase()
    const stock = await prisma.stockItem.findUnique({ where: { partNumber } })
    if (!stock) return res.status(400).json({ message: 'Part number is not registered.' })

    const item = await prisma.bufferItem.create({
      data: {
        partNumber,
        qty: body.qty,
        kanban: body.kanban.trim(),
        operator: body.operator ?? req.user!.name,
        waitingMinutes: 0,
        status: 'pending',
      },
    })
    res.status(201).json(item)
  } catch (error) {
    next(error)
  }
})

const bufferStatusSchema = z.object({
  status: z.enum(['pending', 'stored']),
})

router.patch(
  '/buffer/:id/status',
  requireRole('admin', 'leader'),
  async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = bufferStatusSchema.parse(req.body)
    const item = await prisma.bufferItem.findUnique({
      where: { id: String(req.params.id) },
    })
    if (!item) return res.status(404).json({ message: 'Buffer item not found.' })
    if (item.status === body.status) return res.json(item)
    if (item.status === 'stored' && body.status === 'pending') {
      return res.status(400).json({ message: 'Item yang sudah masuk store tidak dapat dikembalikan.' })
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Klaim status dulu supaya dua permintaan "stored" tidak menambah stok dua kali.
      const claimed = await tx.bufferItem.updateMany({
        where: { id: item.id, status: 'pending' },
        data: { status: 'stored' },
      })
      if (claimed.count === 0) return null

      if (body.status === 'stored') {
        await applyStockMovement(tx, {
          partNumber: item.partNumber,
          delta: item.qty,
          type: 'Store In',
          reference: item.kanban,
          user: req.user!.name,
        })
        await tx.auditLog.create({
          data: {
            title: `Buffer ${item.kanban} masuk store`,
            detail: `${item.partNumber} · ${item.qty} pcs`,
            type: 'inventory',
          },
        })
      }
      return tx.bufferItem.update({
        where: { id: item.id },
        data: {
          status: body.status,
          waitingMinutes: Math.max(
            0,
            Math.round((Date.now() - item.completedAt.getTime()) / 60000),
          ),
        },
      })
    })

    if (!updated) {
      return res.status(409).json({ message: 'Buffer ini sudah diproses. Muat ulang halaman sebelum mencoba lagi.' })
    }
    res.json(updated)
    } catch (error) {
      next(error)
    }
  },
)

router.get('/status/:partNumber', async (req, res, next) => {
  try {
    const stock = await prisma.stockItem.findUnique({
      where: { partNumber: String(req.params.partNumber).toUpperCase() },
    })
    if (!stock) return res.status(404).json({ message: 'Stock item not found.' })
    res.json({ ...stock, recomputedStatus: stockStatus(stock.store, stock.safetyStock, stock.maxStore) })
  } catch (error) {
    next(error)
  }
})

export default router
