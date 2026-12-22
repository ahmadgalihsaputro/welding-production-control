import { registerHooks } from 'node:module'
import { prisma } from '../shared/prisma.js'
import { startUatServer, UatStartupError } from './startUatServer.js'
import { validateUatDatabaseTarget } from './testDatabaseTarget.js'

const target = validateUatDatabaseTarget(process.env)
let printerHook: ReturnType<typeof registerHooks> | undefined
try {
  printerHook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === './printSpool.js' &&
        context.parentURL?.endsWith('/modules/printing/printing.ts')
      ) {
        return nextResolve('../../uat/printerStub.js', context)
      }
      return nextResolve(specifier, context)
    },
  })
  const { default: app } = await import('../app.js')
  printerHook.deregister()
  printerHook = undefined

  const server = await startUatServer(prisma, () => app.listen(4001, '127.0.0.1', () => {
    console.log('WPC UAT backend listening on http://127.0.0.1:4001')
  }), target)

  async function shutdown() {
    await prisma.$disconnect()
    server.close(() => process.exit(0))
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
} catch (error) {
  printerHook?.deregister()
  if (!(error instanceof UatStartupError)) {
    console.error('UAT_STARTUP_STAGE=backend_startup')
    console.error('UAT_FAILURE=BACKEND_STARTUP_FAILED')
  }
  process.exitCode = 1
}
