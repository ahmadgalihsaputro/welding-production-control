// Bootstrap test database isolation — runs BEFORE any test file via --import
// Must not import anything that could trigger Prisma client loading.

import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { formatTestDatabaseDiagnostic, redactDatabaseError } from './testDbUrl.js'

const targetSlot = Symbol.for('wpc.integration.datasource')
const TEST_JWT_SECRET = 'wpc-local-integration-test-secret'

const ALLOWED_NAME = /^wpc_test_[a-zA-Z0-9_]+$/
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const FORBIDDEN = new Set(['wpc', 'postgres', 'template0', 'template1'])
const NUMERIC_OPTIONS = new Set(['connection_limit', 'connect_timeout', 'pool_timeout'])

function assertSafeTestDatabaseUrl(rawUrl: string | undefined): { url: string; name: string; host: string; port: string } {
  const trimmed = rawUrl?.trim()
  if (!trimmed) throw new Error('WPC_TEST_DATABASE_URL kosong atau tidak tersedia.')

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('WPC_TEST_DATABASE_URL bukan URL valid.')
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`Protokol bukan postgres (${parsed.protocol}).`)
  }
  if (!LOOPBACK.has(parsed.hostname)) {
    throw new Error(`Host bukan loopback (${parsed.hostname}). Hanya 127.0.0.1/localhost/::1.`)
  }

  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ''))
  if (!ALLOWED_NAME.test(name)) {
    throw new Error(`Nama database harus cocok ${ALLOWED_NAME} (dapat: ${name || '(kosong)'}).`)
  }
  if (FORBIDDEN.has(name)) {
    throw new Error(`Database terlarang: ${name}.`)
  }
  const seen = new Set<string>()
  for (const [key, value] of parsed.searchParams) {
    const allowed = (key === 'schema' && value === 'public') ||
      (NUMERIC_OPTIONS.has(key) && /^\d+$/.test(value))
    if (seen.has(key) || !allowed) throw new Error('Parameter URL database test tidak diizinkan.')
    seen.add(key)
  }
  if (parsed.hash) throw new Error('Fragmen URL database test tidak diizinkan.')

  parsed.pathname = `/${name}`
  return { url: parsed.href, name, host: parsed.hostname, port: parsed.port || '5432' }
}

// Validate env and register hooks immediately at module load
if (process.env.WPC_TEST_DB !== '1') {
  throw new Error('WPC_TEST_DB=1 wajib.')
}

let target: ReturnType<typeof assertSafeTestDatabaseUrl>
try {
  target = assertSafeTestDatabaseUrl(process.env.WPC_TEST_DATABASE_URL)
} catch (error) {
  throw new Error(redactDatabaseError(error, process.env.WPC_TEST_DATABASE_URL))
}

// Set DATABASE_URL for Prisma Client - this is the most reliable way
process.env.DATABASE_URL = target.url
console.error('[BOOTSTRAP] Test database:', formatTestDatabaseDiagnostic(target))

const require = createRequire(import.meta.url)
const envUrl = new URL('../../src/config/env.ts', import.meta.url).href

if (Reflect.has(globalThis, targetSlot)) {
  throw new Error('DB test harness must initialize before loading Prisma.')
}

Object.defineProperty(globalThis, targetSlot, { value: target.url })

console.error('[BOOTSTRAP] Prisma datasource initialized:', formatTestDatabaseDiagnostic(target))

const envModule = `export const env = {
  nodeEnv: 'test', port: 0, host: '127.0.0.1', jwtSecret: ${JSON.stringify(TEST_JWT_SECRET)},
  jwtExpiresIn: '15m', refreshExpiresIn: '7d', corsOrigin: 'http://localhost:5173',
  databaseUrl: globalThis[Symbol.for('wpc.integration.datasource')]
}`

// Register ESM hooks only for env module replacement
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context)
    if (resolved.url === envUrl) {
      return { url: `data:text/javascript,${encodeURIComponent(envModule)}`, shortCircuit: true }
    }
    return resolved
  },
  load(url, context, nextLoad) {
    return nextLoad(url, context)
  },
})
