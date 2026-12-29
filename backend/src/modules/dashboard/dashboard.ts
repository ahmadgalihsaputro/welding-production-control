import { Router } from 'express'
import { prisma } from '../../shared/prisma.js'
import { authenticate, type AuthenticatedRequest } from '../../middleware/auth.js'
import { operatorQueueWhere } from '../../shared/queueAccess.js'
import { jakartaDateKey } from '../../shared/userShift.js'
import { productionProgressHours, productionProgressWindow, summarizeProductionProgress, summarizeStockStore } from './productionProgress.js'

const router = Router()

router.use(authenticate)

const dateKey = (date = new Date()) => jakartaDateKey(date)

router.get('/production-progress', async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!
    const line = typeof req.query.line === 'string' && req.query.line !== 'all' ? req.query.line : undefined
    const now = new Date()
    const { productionDate, start, shift } = productionProgressWindow(now)
    const scope = { AND: [operatorQueueWhere(user.role, user.areas), line ? { line } : {}] }

    const [progress, queue, stockAlerts, stockItems] = await Promise.all([
      prisma.$transaction(async (tx) => {
        const items = await tx.queueItem.findMany({
          where: {
            ...scope,
            archived: false,
            productionDate: new Date(`${productionDate}T00:00:00Z`),
            planStatus: 'planned',
            line: { not: null },
            targetShift: { in: [1, 2] },
            taken: { gt: 0 },
          },
          select: { id: true, line: true, partNumber: true, taken: true, printedQty: true, createdAt: true },
        })
        const printed = items.filter((item) => item.printedQty > 0)
        if (!printed.length) return summarizeProductionProgress(items, [], [], start, now, line ? 'partNumber' : 'line')

        const jobs = await tx.queuePrintJob.findMany({
          where: { queueItemId: { in: printed.map((item) => item.id) }, spoolStatus: 'spooled' },
          select: { id: true, queueItemId: true },
        })
        const ledger = await tx.ledgerEntry.findMany({
          where: {
            type: 'Store In',
            qty: { gt: 0 },
            time: { gte: new Date(Math.min(...printed.map((item) => item.createdAt.getTime()))), lte: now },
            OR: [
              { reference: { in: jobs.map((job) => `PRINT:${job.id}`) } },
              { reference: { startsWith: 'PRINT-RECOVER:' }, partNumber: { in: [...new Set(printed.map((item) => item.partNumber))] } },
            ],
          },
          select: { reference: true, qty: true, time: true },
        })
        return summarizeProductionProgress(items, jobs, ledger, start, now, line ? 'partNumber' : 'line')
      }, { isolationLevel: 'RepeatableRead' }),
      prisma.queueItem.groupBy({
        by: ['type'],
        where: {
          ...scope,
          archived: false,
          status: { not: 'complete' },
          printStatus: { not: 'printed' },
          type: { in: ['Assy', 'Sub_Assy'] },
          OR: [{ productionDate: null }, { productionDate: new Date(`${productionDate}T00:00:00Z`) }],
        },
        _count: true,
      }),
      prisma.stockItem.count({ where: { status: { in: ['low', 'empty'] } } }),
      prisma.stockItem.findMany({
        where: { category: { in: ['Assy', 'Sub Assy'] } },
        select: {
          partNumber: true,
          category: true,
          store: true,
          maxStore: true,
          productionPart: { select: { line: true } },
        },
      }),
    ])
    const stockStoreSource = stockItems.map((item) => ({
      partNumber: item.partNumber,
      category: item.category,
      store: item.store,
      maxStore: item.maxStore,
      line: item.productionPart?.line ?? null,
    }))

    res.json({
      line: line ?? 'all',
      productionDate,
      shift,
      hours: Array.from({ length: productionProgressHours + 1 }, (_, hour) =>
        new Date(start.getTime() + hour * 60 * 60 * 1000).toISOString()),
      progress,
      queue: {
        assy: queue.find((item) => item.type === 'Assy')?._count ?? 0,
        subAssy: queue.find((item) => item.type === 'Sub_Assy')?._count ?? 0,
      },
      stockAlerts,
      stockStore: {
        assy: summarizeStockStore(stockStoreSource, 'Assy', line),
        subAssy: summarizeStockStore(stockStoreSource, 'Sub Assy', line),
      },
    })
  } catch (error) {
    next(error)
  }
})

router.get('/', async (req, res, next) => {
  try {
    const line = typeof req.query.line === 'string' && req.query.line !== 'all' ? req.query.line : undefined
    const today = new Date()
    const startOfDay = new Date(`${dateKey(today)}T00:00:00+07:00`)
    const sevenDaysAgo = new Date(startOfDay)
    sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 6)

    const lineFilter = line ? { line } : {}

    const [
      queue,
      schedules,
      productionRecords,
      ngRecords,
      completedBoxes,
      stockItems,
      machines,
      activities,
      materialRequests,
      bufferItems,
    ] = await Promise.all([
      prisma.queueItem.findMany({
        where: { status: { not: 'complete' }, printStatus: { not: 'printed' }, ...lineFilter },
        orderBy: { no: 'asc' },
        take: 10,
      }),
      prisma.scheduleItem.findMany({ where: lineFilter }),
      prisma.productionShiftRecord.findMany({
        where: { date: { gte: dateKey(sevenDaysAgo) }, ...lineFilter },
        orderBy: { date: 'asc' },
      }),
      prisma.ngShiftRecord.findMany({
        where: { date: { gte: dateKey(sevenDaysAgo) }, ...lineFilter },
      }),
      prisma.completedBox.findMany({
        where: { completedAt: { gte: startOfDay }, ...(line ? { line } : {}) },
      }),
      prisma.stockItem.findMany({ orderBy: { partNumber: 'asc' } }),
      prisma.machine.findMany({ ...(line ? { where: { line } } : {}), orderBy: { code: 'asc' } }),
      prisma.auditLog.findMany({ where: line ? { line } : {}, orderBy: { time: 'desc' }, take: 8 }),
      prisma.materialRequest.findMany({ where: { status: { in: ['waiting', 'partial'] } }, take: 10 }),
      prisma.bufferItem.findMany({ where: { status: 'pending' }, take: 10 }),
    ])

    const target = schedules.reduce((sum, item) => sum + item.target, 0)
    const actual = schedules.reduce((sum, item) => sum + item.actual, 0)
    const okToday = productionRecords
      .filter((record) => record.date === dateKey(today))
      .reduce((sum, record) => sum + record.ok, 0)
    const ngToday = productionRecords
      .filter((record) => record.date === dateKey(today))
      .reduce((sum, record) => sum + record.ng, 0)
    const completedToday = completedBoxes.reduce((sum, box) => sum + box.qty, 0)

    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(sevenDaysAgo)
      date.setUTCDate(date.getUTCDate() + index)
      return dateKey(date)
    })

    const daily = days.map((date) => {
      const records = productionRecords.filter((record) => record.date === date)
      const schedule = schedules.filter((item) => item.status !== 'complete')
      return {
        date,
        ok: records.reduce((sum, record) => sum + record.ok, 0),
        ng: records.reduce((sum, record) => sum + record.ng, 0),
        target: schedule.reduce((sum, item) => sum + item.target, 0),
      }
    })

    const ngPareto = new Map<string, number>()
    for (const record of ngRecords) {
      ngPareto.set(record.partNumber, (ngPareto.get(record.partNumber) ?? 0) + record.ng)
    }

    res.json({
      generatedAt: new Date().toISOString(),
      line: line ?? 'all',
      kpi: {
        target,
        actual,
        achievement: target > 0 ? Math.round((actual / target) * 1000) / 10 : 0,
        okToday,
        ngToday,
        completedToday,
        queueWaiting: queue.filter((item) => item.status === 'waiting').length,
        queueRunning: queue.filter((item) => item.status === 'running').length,
        stockLow: stockItems.filter((item) => item.status === 'low').length,
        stockEmpty: stockItems.filter((item) => item.status === 'empty').length,
        materialWaiting: materialRequests.length,
        bufferPending: bufferItems.length,
      },
      daily,
      ngPareto: Array.from(ngPareto.entries())
        .map(([partNumber, ng]) => ({ partNumber, ng }))
        .sort((a, b) => b.ng - a.ng)
        .slice(0, 8),
      queue,
      machines,
      schedules,
      completedBoxes,
      stockAlerts: stockItems
        .filter((item) => item.status === 'low' || item.status === 'empty')
        .slice(0, 10),
      materialRequests,
      activities,
    })
  } catch (error) {
    next(error)
  }
})

export default router
