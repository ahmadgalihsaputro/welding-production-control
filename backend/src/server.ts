import { env } from './config/env.js'
import app from './app.js'
import { prisma } from './shared/prisma.js'
import { startBackupScheduler } from './modules/settings/backup.js'

const server = app.listen(env.port, env.host, () => {
  console.log(`WPC backend listening on http://${env.host}:${env.port}`)
})

const stopBackupScheduler = startBackupScheduler()

async function shutdown() {
  stopBackupScheduler()
  await prisma.$disconnect()
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
