import { validateUatDatabaseTarget } from './testDatabaseTarget.js'

const target = (() => {
  try {
    return validateUatDatabaseTarget(process.env)
  } catch (error) {
    console.error('UAT_STARTUP_STAGE=url_validation')
    console.error('UAT_FAILURE=INVALID_DATABASE_TARGET')
    console.error(`UAT_REASON=${error instanceof Error ? error.message : 'Target database rejected.'}`)
    throw new Error('UAT startup stopped before Prisma import.')
  }
})()

process.env.DATABASE_URL = target.url
process.env.NODE_ENV = 'test'
process.env.PORT = '4001'
process.env.HOST = '127.0.0.1'
process.env.CORS_ORIGIN = 'http://127.0.0.1:5175'
process.env.JWT_SECRET = 'wpc-isolated-uat-only-secret'
process.env.STAGE4_OPERATIONS_ENABLED = 'false'
