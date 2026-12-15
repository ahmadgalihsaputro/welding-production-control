import { Router } from 'express'
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import {
  BackupBusyError,
  backupDir,
  pruneExpiredBackups,
  readBackupSettings,
  runBackup,
  withBackupLock,
} from '../lib/backup.js'
import { getPrintingSettings, printingSettingsSchema } from '../lib/printingSettings.js'
import { authenticate, requireRole, type AuthenticatedRequest } from '../middleware/auth.js'

const router = Router()

router.use(authenticate)

router.get('/', async (_req, res, next) => {
  try {
    const rows = await prisma.appSetting.findMany({ orderBy: { key: 'asc' } })
    res.json(Object.fromEntries(rows.map((row) => [row.key, row.value])))
  } catch (error) {
    next(error)
  }
})

router.get('/backups', requireRole('admin', 'leader'), async (_req, res, next) => {
  try {
    if (!existsSync(backupDir)) return res.json([])
    const files = await readdir(backupDir)
    const backups = await Promise.all(
      files
        .filter((file) => file.endsWith('.sql'))
        .map(async (file) => {
          const fileStat = await stat(join(backupDir, file))
          return {
            file,
            size: fileStat.size,
            createdAt: fileStat.mtime.toISOString(),
          }
        }),
    )
    res.json(backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  } catch (error) {
    next(error)
  }
})

router.post('/backup', requireRole('admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const backup = await withBackupLock(() =>
      runBackup({ triggeredBy: req.user?.name ?? 'admin', reason: 'manual' }),
    )
    res.status(201).json(backup)
  } catch (error) {
    if (error instanceof BackupBusyError) return res.status(409).json({ message: error.message })
    next(error)
  }
})

const settingsSchema = z.object({
  value: z.unknown(),
})

const productionCapacitySchema = z.object({
  value: z.object({
    pcsPerHour: z.number().int().positive(),
  }),
})

router.get('/production-capacity', async (_req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: 'production-capacity' },
    })
    if (!setting) return res.json({ pcsPerHour: 40 })
    const parsed = z.object({ pcsPerHour: z.number().int().positive() }).safeParse(setting.value)
    if (!parsed.success) {
      return res.status(500).json({ message: 'Pengaturan kemampuan produksi per jam tidak valid.' })
    }
    res.json(parsed.data)
  } catch (error) {
    next(error)
  }
})

router.put('/production-capacity', requireRole('admin'), async (req, res, next) => {
  try {
    const body = productionCapacitySchema.parse(req.body)
    const setting = await prisma.appSetting.upsert({
      where: { key: 'production-capacity' },
      update: { value: body.value },
      create: { key: 'production-capacity', value: body.value },
    })
    res.json(setting.value)
  } catch (error) {
    next(error)
  }
})

const notificationSettingsSchema = z.object({
  assy: z.object({ low: z.boolean(), high: z.boolean() }),
  subAssy: z.object({ low: z.boolean(), high: z.boolean() }),
  criticalSafety: z.boolean(),
})

type NotificationSettings = z.infer<typeof notificationSettingsSchema>

const defaultNotificationSettings: NotificationSettings = {
  assy: { low: true, high: true },
  subAssy: { low: true, high: true },
  criticalSafety: true,
}

function readNotificationSettings(value: unknown): NotificationSettings {
  const parsed = notificationSettingsSchema.safeParse(value)
  return parsed.success ? parsed.data : defaultNotificationSettings
}

router.get('/notifications', async (_req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({ where: { key: 'notifications' } })
    res.json(readNotificationSettings(setting?.value))
  } catch (error) {
    next(error)
  }
})

router.put('/notifications', requireRole('admin', 'leader'), async (req, res, next) => {
  try {
    const body = z.object({ value: notificationSettingsSchema }).parse(req.body)
    const setting = await prisma.appSetting.upsert({
      where: { key: 'notifications' },
      update: { value: body.value },
      create: { key: 'notifications', value: body.value },
    })
    res.json(setting.value)
  } catch (error) {
    next(error)
  }
})

const CRITICAL_SAFETY_MINUTES = 60

interface StockNotification {
  id: string
  title: string
  body: string
  time: string
  tone: 'danger' | 'warning' | 'info'
  kind: 'low' | 'high' | 'critical'
  partNumber: string
  category: 'Assy' | 'Sub Assy'
}

router.get('/notifications/alerts', async (_req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({ where: { key: 'notifications' } })
    const config = readNotificationSettings(setting?.value)
    const since = new Date(Date.now() - CRITICAL_SAFETY_MINUTES * 60_000)

    const [items, usageRows] = await Promise.all([
      prisma.stockItem.findMany({
        where: { category: { in: ['Assy', 'Sub Assy'] } },
        orderBy: { partNumber: 'asc' },
      }),
      prisma.ledgerEntry.groupBy({
        by: ['partNumber'],
        where: {
          time: { gte: since },
          type: { in: ['Supply Issue', 'Collect Pickup'] },
        },
        _sum: { qty: true },
      }),
    ])

    const usageByPart = new Map(
      usageRows.map((row) => [row.partNumber, Math.abs(row._sum.qty ?? 0)]),
    )
    const alerts: StockNotification[] = []

    for (const item of items) {
      const category: 'Assy' | 'Sub Assy' = item.category === 'Assy' ? 'Assy' : 'Sub Assy'
      const rules = category === 'Assy' ? config.assy : config.subAssy
      const time = item.updatedAt.toISOString()

      if (rules.low && (item.status === 'low' || item.status === 'empty')) {
        alerts.push({
          id: `low-${category}-${item.partNumber}`,
          title: `Stok ${category} rendah`,
          body: `${item.partNumber} · ${item.store} pcs (safety ${item.safetyStock})`,
          time,
          tone: item.status === 'empty' ? 'danger' : 'warning',
          kind: 'low',
          partNumber: item.partNumber,
          category,
        })
      }

      if (rules.high && item.maxStore > 0 && item.store >= item.maxStore) {
        alerts.push({
          id: `high-${category}-${item.partNumber}`,
          title: `Stok ${category} penuh`,
          body: `${item.partNumber} · ${item.store} pcs (max ${item.maxStore})`,
          time,
          tone: 'info',
          kind: 'high',
          partNumber: item.partNumber,
          category,
        })
      }

      const hourlyUsage = usageByPart.get(item.partNumber) ?? 0
      if (config.criticalSafety && item.store > 0 && hourlyUsage > 0) {
        const minutesLeft = Math.floor((item.store / hourlyUsage) * 60)
        if (minutesLeft < CRITICAL_SAFETY_MINUTES) {
          alerts.push({
            id: `critical-${category}-${item.partNumber}`,
            title: `Safety stock ${category} < 1 jam`,
            body: `${item.partNumber} · sisa ${minutesLeft} menit produksi (${item.store} pcs)`,
            time,
            tone: 'danger',
            kind: 'critical',
            partNumber: item.partNumber,
            category,
          })
        }
      }
    }

    const order = { critical: 0, low: 1, high: 2 }
    alerts.sort((a, b) => order[a.kind] - order[b.kind] || a.partNumber.localeCompare(b.partNumber))

    res.json({
      alerts,
      summary: {
        total: alerts.length,
        low: alerts.filter((alert) => alert.kind === 'low').length,
        high: alerts.filter((alert) => alert.kind === 'high').length,
        critical: alerts.filter((alert) => alert.kind === 'critical').length,
      },
    })
  } catch (error) {
    next(error)
  }
})

router.get('/printing', async (_req, res, next) => {
  try {
    res.json(await getPrintingSettings())
  } catch (error) {
    next(error)
  }
})

router.put('/printing', requireRole('admin', 'leader'), async (req, res, next) => {
  try {
    const body = z.object({ value: printingSettingsSchema }).parse(req.body)
    const setting = await prisma.appSetting.upsert({
      where: { key: 'printing' },
      update: { value: body.value },
      create: { key: 'printing', value: body.value },
    })
    res.json(setting.value)
  } catch (error) {
    next(error)
  }
})

const backupSettingsSchema = z.object({
  automatic: z.boolean(),
  schedule: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  retentionDays: z.number().int().min(1).max(365),
})

router.get('/backup', async (_req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({ where: { key: 'backup' } })
    res.json(readBackupSettings(setting?.value))
  } catch (error) {
    next(error)
  }
})

router.put('/backup', requireRole('admin'), async (req, res, next) => {
  try {
    const body = z.object({ value: backupSettingsSchema }).parse(req.body)
    const setting = await prisma.appSetting.findUnique({ where: { key: 'backup' } })
    const value = {
      ...(setting && typeof setting.value === 'object' && setting.value !== null
        ? (setting.value as Record<string, unknown>)
        : {}),
      ...body.value,
    }
    const saved = await prisma.appSetting.upsert({
      where: { key: 'backup' },
      update: { value },
      create: { key: 'backup', value },
    })
    res.json(readBackupSettings(saved.value))
  } catch (error) {
    next(error)
  }
})

const backupFilePattern = /^wpc-[0-9A-Za-z-]+\.sql$/

router.get('/backups/:file/download', requireRole('admin'), (req, res, next) => {
  try {
    const file = String(req.params.file)
    if (!backupFilePattern.test(file)) {
      return res.status(400).json({ message: 'Nama file backup tidak valid.' })
    }
    const filePath = join(backupDir, file)
    if (!existsSync(filePath)) {
      return res.status(404).json({ message: 'File backup tidak ditemukan.' })
    }
    res.download(filePath, file)
  } catch (error) {
    next(error)
  }
})

router.post('/backups/cleanup', requireRole('admin'), async (_req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({ where: { key: 'backup' } })
    const config = readBackupSettings(setting?.value)
    const { deleted, freedBytes } = await pruneExpiredBackups(config.retentionDays)
    if (deleted > 0) {
      await prisma.auditLog.create({
        data: {
          title: 'Bersihkan backup lama',
          detail: `${deleted} file · ${Math.round(freedBytes / 1024)} KB · retensi ${config.retentionDays} hari`,
          type: 'system',
        },
      })
    }
    res.json({ deleted, freedBytes })
  } catch (error) {
    next(error)
  }
})

router.get('/:key', async (req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: String(req.params.key) },
    })
    if (!setting) return res.status(404).json({ message: 'Setting not found.' })
    res.json(setting.value)
  } catch (error) {
    next(error)
  }
})

router.put('/:key', requireRole('admin'), async (req, res, next) => {
  try {
    const body = settingsSchema.parse(req.body)
    const setting = await prisma.appSetting.upsert({
      where: { key: String(req.params.key) },
      update: { value: body.value as object },
      create: { key: String(req.params.key), value: body.value as object },
    })
    res.json(setting.value)
  } catch (error) {
    next(error)
  }
})

// Production calendar endpoints
const productionCalendarSchema = z.object({
  value: z.object({
    workdays: z.array(z.number().int().min(1).max(7)).min(1),
    holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    collectiveLeave: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    workingOverrides: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    configuredAt: z.string().optional(),
  }),
})

router.get('/production-calendar', async (_req, res, next) => {
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: 'production-calendar' },
    })
    if (!setting) {
      // Return default with source indicator
      return res.json({
        workdays: [1, 2, 3, 4, 5, 6],
        holidays: [],
        collectiveLeave: [],
        source: 'default',
      })
    }
    const value = setting.value as Record<string, unknown>
    if (typeof value !== 'object' || value === null) {
      return res.json({
        workdays: [1, 2, 3, 4, 5, 6],
        holidays: [],
        collectiveLeave: [],
        source: 'default',
      })
    }
    const workdays = Array.isArray(value.workdays)
      ? [...new Set(value.workdays.filter(d => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
      : [1, 2, 3, 4, 5, 6]
    const holidays = Array.isArray(value.holidays)
      ? value.holidays.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
      : []
    const collectiveLeave = Array.isArray(value.collectiveLeave)
      ? value.collectiveLeave.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
      : []

    res.json({
      workdays,
      holidays,
      collectiveLeave,
      workingOverrides: Array.isArray(value.workingOverrides)
        ? value.workingOverrides.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
        : [],
      source: 'configured',
      configuredAt: typeof value.configuredAt === 'string' ? value.configuredAt : undefined,
    })
  } catch (error) {
    next(error)
  }
})

router.put('/production-calendar', requireRole('admin'), async (req, res, next) => {
  try {
    const body = productionCalendarSchema.parse(req.body)
    const value = {
      ...body.value,
      configuredAt: new Date().toISOString(),
    }
    const setting = await prisma.appSetting.upsert({
      where: { key: 'production-calendar' },
      update: { value },
      create: { key: 'production-calendar', value },
    })
    res.json({
      workdays: value.workdays,
      holidays: value.holidays,
      collectiveLeave: value.collectiveLeave || [],
      workingOverrides: value.workingOverrides || [],
      source: 'configured',
      configuredAt: value.configuredAt,
    })
  } catch (error) {
    next(error)
  }
})

export default router
