import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const validUrl = 'postgresql://uat-user:uat-password@127.0.0.1:5432/wpc_test_20261212?schema=public'
const validEnv = { WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: validUrl }

test('validates the exact isolated UAT database target and rejects unsafe targets', async () => {
  const targetModule = await import('../../src/uat/testDatabaseTarget.js').catch(() => undefined)
  assert.equal(typeof targetModule?.validateUatDatabaseTarget, 'function')
  const validateUatDatabaseTarget = targetModule!.validateUatDatabaseTarget

  assert.deepEqual(validateUatDatabaseTarget(validEnv), {
    url: validUrl,
    name: 'wpc_test_20261212',
    host: '127.0.0.1',
    port: 5432,
    schema: 'public',
  })
  assert.equal(
    validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: validUrl.replace('127.0.0.1', '[::1]') }).host,
    '[::1]',
  )
  assert.equal(
    validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: validUrl.replace(':5432', '') }).port,
    5432,
  )
  assert.throws(() => validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DB: undefined }), /WPC_TEST_DB/)

  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace('127.0.0.1', 'db.example.com'),
  }), /loopback/)

  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace('wpc_test_20261212', 'wpc'),
  }), /database/i)

  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace(':5432/', ':5433/'),
  }), /port/i)

  for (const url of [
    validUrl.replace('schema=public', 'schema=private'),
    validUrl.replace('?schema=public', ''),
    `${validUrl}&schema=public`,
  ]) {
    assert.throws(() => validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: url }), /schema/i)
  }

  assert.throws(() => validateUatDatabaseTarget({ WPC_TEST_DB: '1' }), /WPC_TEST_DATABASE_URL/)

  const secretUrl = 'postgresql://user-secret:pass-secret@external.example/wpc_test_20261212?schema=public'
  assert.throws(
    () => validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: secretUrl }),
    (error: unknown) => {
      assert.ok(error instanceof Error)
      for (const secret of ['user-secret', 'pass-secret', secretUrl]) assert.equal(error.message.includes(secret), false)
      return true
    },
  )
})

test('preload labels URL validation failure without leaking credentials', () => {
  const result = spawnSync(process.execPath, [
    '--import=tsx',
    '--import=./src/uat/bootstrap.ts',
    '-e',
    'console.log("application imported")',
  ], {
    cwd: process.cwd(),
    env: { ...process.env, WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: '' },
    encoding: 'utf8',
  })
  assert.notEqual(result.status, 0)
  assert.equal(result.stdout.includes('application imported'), false)
  assert.match(result.stderr, /UAT_STARTUP_STAGE=url_validation/)
  assert.match(result.stderr, /UAT_FAILURE=INVALID_DATABASE_TARGET/)
  assert.match(result.stderr, /WPC_TEST_DATABASE_URL wajib tersedia/)
  assert.equal(result.stderr.includes('postgresql://'), false)
})

test('reports exact Prisma identity failure and keeps listener closed', async () => {
  const serverModule = await import('../../src/uat/startUatServer.js').catch(() => undefined)
  assert.equal(typeof serverModule?.startUatServer, 'function')
  const startUatServer = serverModule!.startUatServer
  const calls: string[] = []
  const diagnostics: string[] = []
  const identity = {
    database: 'wpc_test_20261212',
    schema: 'public',
    address: '127.0.0.1',
    port: 5432,
  }
  const prisma = (result: unknown, fail = false) => ({
    async $queryRaw() {
      calls.push('query')
      if (fail) throw new Error('postgresql://secret:credential@host/wpc')
      return result
    },
    async $disconnect() { calls.push('disconnect') },
  })

  await startUatServer(prisma([identity]), () => calls.push('listen'), (line) => diagnostics.push(line))
  assert.deepEqual(calls, ['query', 'listen'])
  assert.ok(diagnostics.some((line) => line.includes('"database":"wpc_test_20261212"')))
  assert.ok(diagnostics.some((line) => line.includes('"address":"127.0.0.1"')))
  for (const address of ['::1', '::ffff:127.0.0.1', '127.0.0.1/32', '::1/128']) {
    calls.length = 0
    diagnostics.length = 0
    await startUatServer(prisma([{ ...identity, address }]), () => calls.push('listen'), (line) => diagnostics.push(line))
    assert.deepEqual(calls, ['query', 'listen'])
    assert.ok(diagnostics.includes(`UAT_DATABASE_IDENTITY=${JSON.stringify({ ...identity, address: address.split('/')[0] })}`))
  }

  for (const [mismatch, expectedFailure] of [
    [{ ...identity, database: 'wpc' }, 'DATABASE_NAME_MISMATCH'],
    [{ ...identity, schema: 'private' }, 'SCHEMA_MISMATCH'],
    [{ ...identity, address: '203.0.113.8' }, 'SERVER_ADDRESS_NOT_LOOPBACK'],
    [{ ...identity, port: 5433 }, 'SERVER_PORT_MISMATCH'],
  ]) {
    calls.length = 0
    diagnostics.length = 0
    await assert.rejects(startUatServer(prisma([mismatch]), () => calls.push('listen'), (line) => diagnostics.push(line)), (error: unknown) => {
      assert.ok(error instanceof Error)
      assert.equal(error.message.includes('credential'), false)
      assert.equal(error.message.includes('postgresql://'), false)
      assert.equal((error as Error & { failure?: string }).failure, expectedFailure)
      return true
    })
    assert.deepEqual(calls, ['query', 'disconnect'])
    assert.ok(diagnostics.includes(`UAT_FAILURE=${expectedFailure}`))
  }

  calls.length = 0
  diagnostics.length = 0
  await assert.rejects(startUatServer(prisma([], true), () => calls.push('listen'), (line) => diagnostics.push(line)), (error: unknown) => {
    assert.equal((error as Error & { failure?: string }).failure, 'DATABASE_CONNECTION_FAILED')
    return true
  })
  assert.deepEqual(calls, ['query', 'disconnect'])
  assert.ok(diagnostics.includes('UAT_FAILURE=DATABASE_CONNECTION_FAILED'))
  assert.equal(diagnostics.some((line) => line.includes('credential') || line.includes('postgresql://')), false)

  calls.length = 0
  diagnostics.length = 0
  await assert.rejects(startUatServer(prisma([]), () => calls.push('listen'), (line) => diagnostics.push(line)), (error: unknown) => {
    assert.equal((error as Error & { failure?: string }).failure, 'DATABASE_IDENTITY_EMPTY')
    return true
  })
  assert.deepEqual(calls, ['query', 'disconnect'])
  assert.ok(diagnostics.includes('UAT_FAILURE=DATABASE_IDENTITY_EMPTY'))
})
