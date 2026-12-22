import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { prisma } from '../../shared/prisma.js'

const execFileAsync = promisify(execFile)

const here = dirname(fileURLToPath(import.meta.url))
export const backupDir = resolve(here, '../../../backups')

export const BACKUP_TIMEZONE = 'Asia/Jakarta'

const backupSettingsSchema = z.object({
  automatic: z.boolean(),
  schedule: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  retentionDays: z.number().int().min(1).max(365),
})

export const defaultBackupSettings = {
  automatic: true,
  schedule: '02:00',
  retentionDays: 30,
}

export interface BackupSettings {
  automatic: boolean
  schedule: string
  retentionDays: number
  lastBackupAt: string | null
}

export function readBackupSettings(value: unknown): BackupSettings {
  if (!value || typeof value !== 'object') return { ...defaultBackupSettings, lastBackupAt: null }
  const parsed = backupSettingsSchema.safeParse(value)
  if (!parsed.success) return { ...defaultBackupSettings, lastBackupAt: null }
  const lastBackupAt =
    'lastBackupAt' in value && typeof value.lastBackupAt === 'string' ? value.lastBackupAt : null
  return { ...parsed.data, lastBackupAt }
}

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: BACKUP_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const dateKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: BACKUP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function jakartaDateKey(date: Date): string {
  const parts = dateKey.formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

/** True only on the configured minute, and never twice on the same Jakarta date. */
export function isBackupDue(
  now: Date,
  settings: Pick<BackupSettings, 'automatic' | 'schedule'>,
  lastBackupAt: string | null,
): boolean {
  if (!settings.automatic) return false
  if (clock.format(now) !== settings.schedule) return false
  if (!lastBackupAt) return true
  const last = new Date(lastBackupAt)
  if (Number.isNaN(last.getTime())) return true
  return jakartaDateKey(last) !== jakartaDateKey(now)
}

/** pg_dump connection flags without the password; PGPASSWORD carries the secret. */
export function backupConnectionArgs(databaseUrl: string) {
  const url = new URL(databaseUrl)
  const database = url.pathname.replace(/^\//, '')
  return {
    args: [
      '-h',
      url.hostname,
      '-p',
      url.port || '5432',
      '-U',
      decodeURIComponent(url.username),
      '-d',
      database,
    ],
    env: { PGPASSWORD: decodeURIComponent(url.password) },
  }
}

export function pgDumpPath(): string {
  const candidates = [process.env.PG_DUMP_PATH, '/usr/lib/postgresql/16/bin/pg_dump', 'pg_dump'].filter(
    (value): value is string => Boolean(value),
  )
  const found = candidates.find((candidate) => candidate === 'pg_dump' || existsSync(candidate))
  if (!found) throw new Error('pg_dump tidak ditemukan. Set PG_DUMP_PATH.')
  return found
}

export async function pruneExpiredBackups(retentionDays: number) {
  if (!existsSync(backupDir)) return { deleted: 0, freedBytes: 0 }
  const cutoff = Date.now() - retentionDays * 86_400_000
  const files = (await readdir(backupDir)).filter((file) => file.endsWith('.sql'))
  let deleted = 0
  let freedBytes = 0
  for (const file of files) {
    const filePath = join(backupDir, file)
    const fileStat = await stat(filePath)
    if (fileStat.mtime.getTime() >= cutoff) continue
    await unlink(filePath)
    deleted += 1
    freedBytes += fileStat.size
  }
  return { deleted, freedBytes }
}

export interface RunBackupOptions {
  triggeredBy: string
  reason: 'manual' | 'automatic'
}

/** Writes a dump to a temp file, renames it on success, then applies retention. */
export async function runBackup(options: RunBackupOptions) {
  await mkdir(backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(backupDir, `wpc-${stamp}.sql`)
  const temp = `${file}.tmp`
  const dump = pgDumpPath()
  const connection = backupConnectionArgs(env.databaseUrl)

  try {
    await execFileAsync(
      dump,
      [...connection.args, '--no-owner', '--file', temp],
      { env: { ...process.env, ...connection.env } },
    )
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    await prisma.auditLog.create({
      data: {
        title: 'Backup database gagal',
        detail: `${options.reason} · ${options.triggeredBy} · ${error instanceof Error ? error.message.slice(0, 300) : 'pg_dump gagal'}`,
        type: 'system',
      },
    }).catch(() => undefined)
    throw error
  }

  const fileStat = await stat(file)
  const createdAt = fileStat.mtime.toISOString()
  const setting = await prisma.appSetting.findUnique({ where: { key: 'backup' } })
  const current = readBackupSettings(setting?.value)
  await prisma.appSetting.upsert({
    where: { key: 'backup' },
    update: { value: { ...current, lastBackupAt: createdAt } },
    create: { key: 'backup', value: { ...defaultBackupSettings, lastBackupAt: createdAt } },
  })

  await prisma.auditLog.create({
    data: {
      title: options.reason === 'manual' ? 'Backup database dibuat' : 'Backup otomatis dibuat',
      detail: `${file} · ${Math.round(fileStat.size / 1024)} KB · oleh ${options.triggeredBy}`,
      type: 'system',
    },
  })

  const pruned = await pruneExpiredBackups(current.retentionDays)
  if (pruned.deleted > 0) {
    await prisma.auditLog.create({
      data: {
        title: 'Bersihkan backup lama',
        detail: `${pruned.deleted} file · ${Math.round(pruned.freedBytes / 1024)} KB · retensi ${current.retentionDays} hari`,
        type: 'system',
      },
    })
  }

  return { file, size: fileStat.size, createdAt }
}

let timer: ReturnType<typeof setInterval> | null = null

export class BackupBusyError extends Error {
  constructor() {
    super('Backup lain sedang berjalan. Coba lagi setelah selesai.')
    this.name = 'BackupBusyError'
  }
}

/**
 * One pinned connection holds a session advisory lock for the whole backup.
 * Prisma may otherwise hand the unlock to a different pooled connection.
 */
export function withBackupLock<T>(work: () => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      const lock = await tx.$queryRawUnsafe<Array<{ locked: boolean }>>(
        "SELECT pg_try_advisory_lock(hashtext('wpc.backup')) AS locked",
      )
      if (!lock[0]?.locked) throw new BackupBusyError()
      try {
        return await work()
      } finally {
        await tx.$executeRawUnsafe("SELECT pg_advisory_unlock(hashtext('wpc.backup'))")
      }
    },
    { timeout: 30 * 60_000 },
  )
}

/** Runs every minute; the advisory lock keeps one backup across processes. */
export function startBackupScheduler(intervalMs = 60_000) {
  if (timer) return () => undefined
  let running = false

  const tick = async () => {
    if (running) return
    running = true
    try {
      await withBackupLock(async () => {
        const setting = await prisma.appSetting.findUnique({ where: { key: 'backup' } })
        const settings = readBackupSettings(setting?.value)
        if (!isBackupDue(new Date(), settings, settings.lastBackupAt)) return
        await runBackup({ triggeredBy: 'scheduler', reason: 'automatic' })
      })
    } catch (error) {
      if (!(error instanceof BackupBusyError)) {
        // A failed backup must never take the API server down.
        console.error('Backup scheduler failed', error)
      }
    } finally {
      running = false
    }
  }

  timer = setInterval(() => void tick(), intervalMs)
  timer.unref?.()
  void tick()
  return () => {
    if (timer) clearInterval(timer)
    timer = null
  }
}
