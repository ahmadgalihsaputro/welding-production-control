// Validasi murni URL database test. Tidak membuka koneksi apa pun.
// Dipakai oleh testDbGuard.ts (runtime) dan unit test (penolakan URL tidak aman).

const ALLOWED_NAME = /^wpc_test_[a-zA-Z0-9_]+$/
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const FORBIDDEN = new Set(['wpc', 'postgres', 'template0', 'template1'])
const NUMERIC_OPTIONS = new Set(['connection_limit', 'connect_timeout', 'pool_timeout'])

export interface TestDatabaseTarget {
  /** URL asli (berisi credential; jangan dicetak) */
  url: string
  name: string
  host: string
  port: string
}

export function formatTestDatabaseDiagnostic(target: Pick<TestDatabaseTarget, 'name' | 'host' | 'port'>): string {
  return `host=${target.host} port=${target.port} database=${target.name} status=valid`
}

export function redactDatabaseError(error: unknown, rawUrl?: string): string {
  let message = error instanceof Error ? error.message : String(error)
  if (rawUrl) {
    message = message.split(rawUrl).join('[database URL redacted]')
    try {
      const parsed = new URL(rawUrl)
      for (const secret of [decodeURIComponent(parsed.username), decodeURIComponent(parsed.password), ...parsed.searchParams.values()]) {
        if (secret) message = message.split(secret).join('[redacted]')
      }
    } catch {
      // Exact raw URL replacement still protects malformed connection strings.
    }
  }
  return message.replace(/(?:postgres(?:ql)?:\/\/)[^\s"'`]+/gi, '[database URL redacted]')
}

/**
 * Validasi WPC_TEST_DATABASE_URL. Melempar Error untuk setiap kondisi yang
 * berisiko menyambung ke database non-test. Tidak pernah membuka koneksi.
 */
export function assertSafeTestDatabaseUrl(rawUrl: string | undefined): TestDatabaseTarget {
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

  // Send exactly the database path that passed validation to the PostgreSQL driver.
  parsed.pathname = `/${name}`
  return { url: parsed.href, name, host: parsed.hostname, port: parsed.port || '5432' }
}

export function prepareTestDatabase(env: Readonly<NodeJS.ProcessEnv>): TestDatabaseTarget {
  if (env.WPC_TEST_DB !== '1') throw new Error('WPC_TEST_DB=1 wajib.')
  return assertSafeTestDatabaseUrl(env.WPC_TEST_DATABASE_URL)
}

export async function afterDatabasePreflight<T>(
  expected: string,
  probe: () => Promise<string | undefined>,
  next: () => T | Promise<T>,
): Promise<T> {
  if (await probe() !== expected) {
    throw new Error(`current_database() tidak cocok dengan ${expected}.`)
  }
  return next()
}
