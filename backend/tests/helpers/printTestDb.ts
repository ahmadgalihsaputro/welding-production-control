// Preflight database test. Cetak identitas target tanpa credential, lalu jalankan guard.
// Jalankan: npx tsx tests/helpers/printTestDb.ts
const rawUrl = process.env.WPC_TEST_DATABASE_URL?.trim()

function safeSummary(url: string | undefined) {
  if (!url) return { database: '(tidak diset)', host: '(tidak diset)', port: '(tidak diset)' }
  try {
    const parsed = new URL(url)
    return {
      database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
      host: parsed.hostname,
      port: parsed.port || '5432',
    }
  } catch {
    return { database: '(URL tidak valid)', host: '(URL tidak valid)', port: '(URL tidak valid)' }
  }
}

const summary = safeSummary(rawUrl)
console.log(`[preflight] WPC_TEST_DB=${process.env.WPC_TEST_DB ?? '(tidak diset)'}`)
console.log(`[preflight] database=${summary.database}`)
console.log(`[preflight] host=${summary.host} port=${summary.port}`)
console.log('[preflight] credential: tidak ditampilkan')

await import('./testDbGuard.js')
console.log('[preflight] guard: OK, current_database() cocok')
