import app from '../app.js'
import { prisma } from '../lib/prisma.js'
import { startUatServer, UatStartupError } from './startUatServer.js'

try {
  const server = await startUatServer(prisma, () => app.listen(4001, '127.0.0.1', () => {
    console.log('WPC UAT backend listening on http://127.0.0.1:4001')
  }))

  async function shutdown() {
    await prisma.$disconnect()
    server.close(() => process.exit(0))
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
} catch (error) {
  if (!(error instanceof UatStartupError)) {
    console.error('UAT_STARTUP_STAGE=backend_startup')
    console.error('UAT_FAILURE=BACKEND_STARTUP_FAILED')
  }
  process.exitCode = 1
}
