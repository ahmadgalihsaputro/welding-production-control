import fs from 'node:fs'
import { registerHooks } from 'node:module'
import { basename } from 'node:path'

delete process.env.STAGE4_OPERATIONS_ENABLED
process.env.DATABASE_URL = 'postgresql://unit:unit@127.0.0.1:1/wpc_unit_dummy'
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'wpc-unit-only-not-a-secret'

// Prisma 5 checks for .env independently of the application's dotenv/config import.
const existsSync = fs.existsSync
fs.existsSync = (path) => {
  if (typeof path === 'string' && basename(path) === '.env') return false
  return existsSync(path)
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'dotenv/config') {
      return { url: 'data:text/javascript,', shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
