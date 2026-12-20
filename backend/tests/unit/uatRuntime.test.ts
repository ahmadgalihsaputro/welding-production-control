import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const validUrl = 'postgresql://uat-user:uat-password@127.0.0.1:5433/wpc_test_20261220_remediation?schema=public'
const validEnv = { WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: validUrl }

test('validates the exact isolated UAT database target and rejects unsafe targets', async () => {
  const targetModule = await import('../../src/uat/testDatabaseTarget.js').catch(() => undefined)
  assert.equal(typeof targetModule?.validateUatDatabaseTarget, 'function')
  const validateUatDatabaseTarget = targetModule!.validateUatDatabaseTarget

  assert.deepEqual(validateUatDatabaseTarget(validEnv), {
    url: validUrl,
    name: 'wpc_test_20261220_remediation',
    host: '127.0.0.1',
    port: 5433,
    schema: 'public',
  })
  assert.equal(
    validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: validUrl.replace('127.0.0.1', '[::1]') }).host,
    '[::1]',
  )
  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace(':5433', ''),
  }), /port/i)
  assert.throws(() => validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DB: undefined }), /WPC_TEST_DB/)

  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace('127.0.0.1', 'db.example.com'),
  }), /loopback/)

  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace('wpc_test_20261220_remediation', 'wpc'),
  }), /database/i)

  assert.throws(() => validateUatDatabaseTarget({
    ...validEnv,
    WPC_TEST_DATABASE_URL: validUrl.replace('wpc_test_20261220_remediation', 'wpc_test_local_20261218'),
  }), /database/i)

  for (const url of [
    validUrl.replace('schema=public', 'schema=private'),
    validUrl.replace('?schema=public', ''),
    `${validUrl}&schema=public`,
  ]) {
    assert.throws(() => validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: url }), /schema/i)
  }

  assert.throws(() => validateUatDatabaseTarget({ WPC_TEST_DB: '1' }), /WPC_TEST_DATABASE_URL/)

  const secretUrl = 'postgresql://user-secret:pass-secret@external.example/wpc_test_20261220_remediation?schema=public'
  assert.throws(
    () => validateUatDatabaseTarget({ ...validEnv, WPC_TEST_DATABASE_URL: secretUrl }),
    (error: unknown) => {
      assert.ok(error instanceof Error)
      for (const secret of ['user-secret', 'pass-secret', secretUrl]) assert.equal(error.message.includes(secret), false)
      return true
    },
  )
})

test('UAT fixed clock controls implicit time without changing explicit Date values', async () => {
  const clockModule = await import('../../src/uat/fixedClock.js').catch(() => undefined)
  assert.equal(typeof clockModule?.createUatDateConstructor, 'function')
  const UatDate = clockModule!.createUatDateConstructor('2026-12-21T13:29:59.000Z')
  const fixedMilliseconds = Date.parse('2026-12-21T13:29:59.000Z')

  assert.equal(UatDate.now(), fixedMilliseconds)
  assert.equal(new UatDate().toISOString(), '2026-12-21T13:29:59.000Z')
  assert.equal(UatDate.parse('2026-12-21T13:30:00.000Z'), Date.parse('2026-12-21T13:30:00.000Z'))
  assert.equal(new UatDate('2026-12-22T01:00:00.000Z').toISOString(), '2026-12-22T01:00:00.000Z')
  assert.throws(() => clockModule!.createUatDateConstructor('not-a-timestamp'), /WPC_UAT_NOW/)
})

test('UAT bootstrap applies the fixed clock only when explicitly configured', () => {
  const fixedNow = '2026-12-21T13:29:59.000Z'
  const result = spawnSync(process.execPath, [
    '--import=tsx',
    '--import=./src/uat/bootstrap.ts',
    '-e',
    'console.log(new Date().toISOString()); console.log(Date.now())',
  ], {
    cwd: process.cwd(),
    env: { ...process.env, ...validEnv, WPC_UAT_NOW: fixedNow },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /2026-12-21T13:29:59\.000Z/)
  assert.ok(result.stdout.includes(String(Date.parse(fixedNow))))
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

test('UAT enables Stage 4 only after identity verification and before listener opens', async () => {
  const serverModule = await import('../../src/uat/startUatServer.js')
  const identity = {
    database: 'wpc_test_20261220_remediation',
    schema: 'public',
    address: '127.0.0.1',
    port: 5433,
  }
  const target = { name: identity.database, schema: identity.schema, port: identity.port }
  const previousGate = process.env.STAGE4_OPERATIONS_ENABLED
  const calls: string[] = []
  const prisma = {
    async $queryRaw() { calls.push('query'); return [identity] },
    async $disconnect() { calls.push('disconnect') },
  }
  try {
    process.env.STAGE4_OPERATIONS_ENABLED = 'false'
    await serverModule.startUatServer(prisma, () => {
      assert.equal(process.env.STAGE4_OPERATIONS_ENABLED, 'true')
      calls.push('listen')
    }, target, () => {})
    assert.deepEqual(calls, ['query', 'listen'])

    process.env.STAGE4_OPERATIONS_ENABLED = 'false'
    await assert.rejects(serverModule.startUatServer({
      async $queryRaw() { return [{ ...identity, database: 'wpc' }] },
      async $disconnect() { calls.push('disconnect') },
    }, () => calls.push('unsafe-listen'), target, () => {}))
    assert.equal(process.env.STAGE4_OPERATIONS_ENABLED, 'false')
    assert.equal(calls.includes('unsafe-listen'), false)
  } finally {
    if (previousGate === undefined) delete process.env.STAGE4_OPERATIONS_ENABLED
    else process.env.STAGE4_OPERATIONS_ENABLED = previousGate
  }
})

test('UAT printer stub controls outcomes without calling a system spooler', async () => {
  const stubModule = await import('../../src/uat/printerStub.js').catch(() => undefined)
  assert.equal(typeof stubModule?.setUatPrinterStubOutcome, 'function')
  assert.equal(typeof stubModule?.resetUatPrinterStub, 'function')
  const stub = stubModule!
  stub.resetUatPrinterStub()
  try {
    assert.deepEqual(await stub.listWindowsPrinters(), ['WPC UAT Printer'])
    await stub.printTestPageToPrinter('WPC UAT Printer')
    await stub.spoolPngToPrinter({ printer: 'WPC UAT Printer', pngBase64: 'unused' })
    assert.equal(stub.getUatPrinterStubCallCount(), 1)

    stub.setUatPrinterStubOutcome('failed')
    await assert.rejects(
      stub.spoolPngToPrinter({ printer: 'WPC UAT Printer', pngBase64: 'unused' }),
      /UAT printer stub: failed/,
    )
    stub.setUatPrinterStubOutcome('unknown')
    await assert.rejects(
      stub.spoolPngToPrinter({ printer: 'WPC UAT Printer', pngBase64: 'unused' }),
      /UAT printer stub: unknown/,
    )
    assert.equal(stub.getUatPrinterStubCallCount(), 3)
  } finally {
    stub.resetUatPrinterStub()
  }
})

test('reports exact Prisma identity failure and keeps listener closed', async () => {
  const serverModule = await import('../../src/uat/startUatServer.js').catch(() => undefined)
  assert.equal(typeof serverModule?.startUatServer, 'function')
  const startUatServer = serverModule!.startUatServer
  const calls: string[] = []
  const diagnostics: string[] = []
  const identity = {
    database: 'wpc_test_20261220_remediation',
    schema: 'public',
    address: '127.0.0.1',
    port: 5433,
  }
  const expectedTarget = {
    name: identity.database,
    schema: identity.schema,
    port: identity.port,
  }
  const prisma = (result: unknown, fail = false) => ({
    async $queryRaw() {
      calls.push('query')
      if (fail) throw new Error('postgresql://secret:credential@host/wpc')
      return result
    },
    async $disconnect() { calls.push('disconnect') },
  })

  await startUatServer(prisma([identity]), () => calls.push('listen'), expectedTarget, (line) => diagnostics.push(line))
  assert.deepEqual(calls, ['query', 'listen'])
  assert.ok(diagnostics.some((line) => line.includes('"database":"wpc_test_20261220_remediation"')))
  assert.ok(diagnostics.some((line) => line.includes('"address":"127.0.0.1"')))
  for (const address of ['::1', '::ffff:127.0.0.1', '127.0.0.1/32', '::1/128']) {
    calls.length = 0
    diagnostics.length = 0
    await startUatServer(
      prisma([{ ...identity, address }]),
      () => calls.push('listen'),
      expectedTarget,
      (line) => diagnostics.push(line),
    )
    assert.deepEqual(calls, ['query', 'listen'])
    assert.ok(diagnostics.includes(`UAT_DATABASE_IDENTITY=${JSON.stringify({ ...identity, address: address.split('/')[0] })}`))
  }

  for (const [mismatch, expectedFailure] of [
    [{ ...identity, database: 'wpc' }, 'DATABASE_NAME_MISMATCH'],
    [{ ...identity, schema: 'private' }, 'SCHEMA_MISMATCH'],
    [{ ...identity, address: '203.0.113.8' }, 'SERVER_ADDRESS_NOT_LOOPBACK'],
    [{ ...identity, port: 5432 }, 'SERVER_PORT_MISMATCH'],
  ]) {
    calls.length = 0
    diagnostics.length = 0
    await assert.rejects(startUatServer(
      prisma([mismatch]),
      () => calls.push('listen'),
      expectedTarget,
      (line) => diagnostics.push(line),
    ), (error: unknown) => {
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
  await assert.rejects(startUatServer(
    prisma([], true),
    () => calls.push('listen'),
    expectedTarget,
    (line) => diagnostics.push(line),
  ), (error: unknown) => {
    assert.equal((error as Error & { failure?: string }).failure, 'DATABASE_CONNECTION_FAILED')
    return true
  })
  assert.deepEqual(calls, ['query', 'disconnect'])
  assert.ok(diagnostics.includes('UAT_FAILURE=DATABASE_CONNECTION_FAILED'))
  assert.equal(diagnostics.some((line) => line.includes('credential') || line.includes('postgresql://')), false)

  calls.length = 0
  diagnostics.length = 0
  await assert.rejects(startUatServer(
    prisma([]),
    () => calls.push('listen'),
    expectedTarget,
    (line) => diagnostics.push(line),
  ), (error: unknown) => {
    assert.equal((error as Error & { failure?: string }).failure, 'DATABASE_IDENTITY_EMPTY')
    return true
  })
  assert.deepEqual(calls, ['query', 'disconnect'])
  assert.ok(diagnostics.includes('UAT_FAILURE=DATABASE_IDENTITY_EMPTY'))
})
