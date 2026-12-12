// Validasi murni URL database test. Tidak membuka koneksi apa pun.
// Dipakai oleh testDbGuard.ts (runtime) dan unit test (penolakan URL tidak aman).

const ALLOWED_NAME = /^wpc_test_[a-zA-Z0-9_]+$/
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const FORBIDDEN = new Set(['wpc', 'postgres', 'template0', 'template1'])

export interface TestDatabaseTarget {
  /** URL asli (berisi credential; jangan dicetak) */
  url: string
  name: string
  host: string
  port: string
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

  return { url: trimmed, name, host: parsed.hostname, port: parsed.port || '5432' }
}
