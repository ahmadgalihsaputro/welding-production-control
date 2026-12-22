import '../helpers/testDbGuard.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const { backupConnectionArgs, isBackupDue } = await import('../../src/modules/settings/backup.js')

const settings = { automatic: true, schedule: '02:00', retentionDays: 30 }

test('automatic backup runs once at the configured Jakarta time', () => {
  // 02:00 Asia/Jakarta === 19:00 UTC previous day.
  assert.equal(isBackupDue(new Date('2026-12-08T19:00:00.000Z'), settings, null), true)
  assert.equal(isBackupDue(new Date('2026-12-08T19:01:00.000Z'), settings, null), false)
  assert.equal(isBackupDue(new Date('2026-12-08T18:59:00.000Z'), settings, null), false)
})

test('automatic backup does not repeat after a successful run on the same Jakarta date', () => {
  assert.equal(
    isBackupDue(new Date('2026-12-08T19:00:00.000Z'), settings, '2026-12-08T19:00:05.000Z'),
    false,
  )
  assert.equal(
    isBackupDue(new Date('2026-12-09T19:00:00.000Z'), settings, '2026-12-08T19:00:05.000Z'),
    true,
  )
})

test('automatic backup stays off when the setting is disabled', () => {
  assert.equal(
    isBackupDue(new Date('2026-12-08T19:00:00.000Z'), { ...settings, automatic: false }, null),
    false,
  )
})

test('pg_dump receives the password through PGPASSWORD, never through argv', () => {
  const { args, env } = backupConnectionArgs('postgresql://postgres:123456@localhost:5432/wpc?schema=public')
  assert.ok(env.PGPASSWORD === '123456')
  assert.ok(!args.some((arg) => arg.includes('123456')), 'password must not appear in process args')
  assert.deepEqual(args, ['-h', 'localhost', '-p', '5432', '-U', 'postgres', '-d', 'wpc'])
})

test('backup writes a temp file and prunes only after a successful dump', () => {
  const source = readFileSync(new URL('../../src/modules/settings/backup.ts', import.meta.url), 'utf8')
  const runStart = source.indexOf('export async function runBackup')
  const block = source.slice(runStart, source.indexOf('export function startBackupScheduler', runStart))
  assert.ok(block.includes('.tmp'), 'dump must target a temporary file')
  assert.ok(block.indexOf('rename(') > block.indexOf('execFileAsync'), 'temp file is renamed after the dump')
  assert.ok(block.indexOf('pruneExpiredBackups') > block.indexOf('rename('), 'retention runs after success')
})

test('scheduler is started by the server and cannot crash it', () => {
  const server = readFileSync(new URL('../../src/server.ts', import.meta.url), 'utf8')
  assert.ok(server.includes('startBackupScheduler'), 'server must start the backup scheduler')
  const source = readFileSync(new URL('../../src/modules/settings/backup.ts', import.meta.url), 'utf8')
  assert.ok(source.includes('pg_try_advisory_lock'), 'scheduler must take a cross-process lock')
  assert.ok(source.includes('withBackupLock'), 'manual and automatic runs must share one lock')
  const start = source.indexOf('export function startBackupScheduler')
  const block = source.slice(start)
  assert.ok(block.includes('catch'), 'scheduler failures must be contained')
})

test('backup download is Admin only', () => {
  const source = readFileSync(new URL('../../src/modules/settings/settings.ts', import.meta.url), 'utf8')
  const start = source.indexOf("'/backups/:file/download'")
  const route = source.slice(start, source.indexOf("router.post('/backups/cleanup'", start))
  assert.ok(route.includes("requireRole('admin')"), 'backup download must be admin only')
})
