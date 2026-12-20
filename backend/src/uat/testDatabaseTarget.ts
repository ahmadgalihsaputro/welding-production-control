export interface UatDatabaseTarget {
  url: string
  name: 'wpc_test_20261220_remediation'
  host: '127.0.0.1' | '[::1]'
  port: 5433
  schema: 'public'
}

export function validateUatDatabaseTarget(env: Readonly<NodeJS.ProcessEnv>): UatDatabaseTarget {
  if (env.WPC_TEST_DB !== '1') throw new Error('WPC_TEST_DB=1 wajib.')

  const rawUrl = env.WPC_TEST_DATABASE_URL?.trim()
  if (!rawUrl) throw new Error('WPC_TEST_DATABASE_URL wajib tersedia dari environment proses.')

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('WPC_TEST_DATABASE_URL bukan URL PostgreSQL yang valid.')
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error('Protokol URL database harus PostgreSQL.')
  }

  const host = parsed.hostname
  if (host !== '127.0.0.1' && host !== '[::1]') {
    throw new Error('Host database UAT harus loopback.')
  }
  if (parsed.port !== '5433') throw new Error('Port database UAT harus 5433.')
  if (decodeURIComponent(parsed.pathname.replace(/^\//, '')) !== 'wpc_test_20261220_remediation') {
    throw new Error('Database UAT harus wpc_test_20261220_remediation.')
  }

  const schemas = parsed.searchParams.getAll('schema')
  if (schemas.length !== 1 || schemas[0] !== 'public' || [...parsed.searchParams.keys()].length !== 1) {
    throw new Error('Schema database UAT harus satu parameter schema=public.')
  }
  if (parsed.hash) throw new Error('URL database UAT tidak boleh memiliki fragment.')

  return {
    url: parsed.href,
    name: 'wpc_test_20261220_remediation',
    host,
    port: 5433,
    schema: 'public',
  }
}
