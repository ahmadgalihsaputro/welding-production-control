import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const repoRoot = new URL('../../..', import.meta.url)
const envSource = readFileSync(new URL('backend/src/config/env.ts', repoRoot), 'utf8')
const serverSource = readFileSync(new URL('backend/src/server.ts', repoRoot), 'utf8')
const backendReadme = readFileSync(new URL('backend/README.md', repoRoot), 'utf8')
const frontendReadme = readFileSync(new URL('frontend/README.md', repoRoot), 'utf8')

test('env reads HOST with default 127.0.0.1 as env.host', () => {
  assert.ok(
    process.env.DATABASE_URL === 'postgresql://unit:unit@127.0.0.1:1/wpc_unit_dummy',
    'Unit tests must use the dummy DATABASE_URL. Run via npm test.',
  )
  assert.notEqual(process.env.STAGE4_OPERATIONS_ENABLED, 'true', 'Unit tests must start with Stage 4 disabled.')
  assert.ok(envSource.includes('process.env.HOST'), 'env.ts must read HOST')
  assert.ok(envSource.includes("'127.0.0.1'"), 'env.host must default to 127.0.0.1')
  assert.ok(envSource.includes('host:'), 'env must expose host')
})

test('server listens on env.port and env.host', () => {
  assert.ok(serverSource.includes('app.listen(env.port, env.host'), 'server.ts must call listen(env.port, env.host, ...)')
})

for (const [name, readme] of [
  ['backend', backendReadme],
  ['frontend', frontendReadme],
] as const) {
  test(`${name} README documents LAN setup`, () => {
    assert.ok(readme.includes('HOST=0.0.0.0'), 'must document HOST=0.0.0.0')
    assert.ok(readme.includes('CORS_ORIGIN'), 'must document explicit CORS_ORIGIN allowlist')
    assert.ok(readme.includes('VITE_API_URL=http://<IP-PC-LAN>:4000/api'), 'must document VITE_API_URL=http://<IP-PC-LAN>:4000/api')
    assert.ok(readme.includes('--host 0.0.0.0'), 'must document Vite --host 0.0.0.0')
    assert.ok(readme.includes('/tools/scanner-simulator'), 'must document hidden simulator URL /tools/scanner-simulator')
    assert.ok(/no public internet exposure/i.test(readme), 'must state no public internet exposure')
  })

  test(`${name} README documents pairing-only wireless payload and SSE behavior`, () => {
    assert.ok(readme.includes('SCN-XXXXXXXX'), 'must document pairing code prefix SCN-XXXXXXXX')
    assert.ok(/pairing/i.test(readme), 'must document pairing-only wireless payload')
    assert.ok(readme.includes('/api/scan/events'), 'must document SSE endpoint /api/scan/events')
    assert.ok(readme.includes('text/event-stream'), 'must document SSE content type')
    assert.ok(!/token pengguna aktif/i.test(readme), 'wireless scan must not require an active user token')
    assert.ok(!/butuh token, kecuali daftar antrian/i.test(readme), 'scan section must not claim token required')
  })
}
