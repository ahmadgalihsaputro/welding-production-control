import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import type { PrismaClient } from '@prisma/client'
import ts from 'typescript'
import { prepareTestDatabase, afterDatabasePreflight, formatTestDatabaseDiagnostic, redactDatabaseError } from '../helpers/testDbUrl.js'
import { createFixtureScope, cleanupWeeklyPlans } from '../helpers/fixtureScope.js'
import { isolateGeneratedPrisma } from '../helpers/testDbIsolation.js'
import { planningFixtures } from '../helpers/planningFixtures.js'

const safeUrl = 'postgresql://test@127.0.0.1/wpc_test_20261212?schema=public'

test('database diagnostics and errors never expose credentials or URL parameters', () => {
  const dummyUrl = 'postgresql://dummy-user:dummy-password@127.0.0.1/wpc_test_20261212?schema=public'
  const errorUrl = `${dummyUrl}&token=dummy-secret`
  const target = prepareTestDatabase({ WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: dummyUrl })
  const output = formatTestDatabaseDiagnostic(target)
  const error = redactDatabaseError(new Error(`Connection failed for ${errorUrl}`), errorUrl)

  for (const secret of ['dummy-user', 'dummy-password', 'dummy-secret', 'schema=public', dummyUrl]) {
    assert.equal(output.includes(secret), false)
    assert.equal(error.includes(secret), false)
  }
  assert.match(output, /host=127\.0\.0\.1/)
  assert.match(output, /port=5432/)
  assert.match(output, /database=wpc_test_20261212/)
  assert.match(output, /status=valid/)
})

test('preflight accepts only explicit test config without changing inherited config', () => {
  const inherited = Object.freeze({ WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: safeUrl, DATABASE_URL: 'unused' })
  assert.equal(prepareTestDatabase(inherited).url, safeUrl)
  assert.equal(inherited.DATABASE_URL, 'unused')
  assert.throws(() => prepareTestDatabase({ DATABASE_URL: safeUrl }))
  assert.throws(() => prepareTestDatabase({ WPC_TEST_DB: '1' }))
})

test('preflight rejects PostgreSQL connection parameter overrides', () => {
  assert.throws(() => prepareTestDatabase({
    WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: `${safeUrl}&host=remote`,
  }), /parameter/i)
})

test('Prisma bootstrap strips dotenv paths and uses only the injected test datasource', () => {
  const generated = `
    const config = {
      relativeEnvPaths: { schemaEnvPath: '.env' },
      inlineDatasources: { db: { url: { fromEnvVar: 'DATABASE_URL' } } }
    }
    warnEnvConflicts({ ...config.relativeEnvPaths })
    observe(config.inlineDatasources.db.url)
  `
  const globals = {
    [Symbol.for('wpc.integration.datasource')]: safeUrl,
    warnEnvConflicts(paths: Record<string, unknown>) {
      assert.deepEqual(Object.keys(paths), [])
    },
    observe(url: { fromEnvVar: unknown; value: unknown }) {
      assert.equal(url.fromEnvVar, null)
      assert.equal(url.value, safeUrl)
    },
  }
  runInNewContext(isolateGeneratedPrisma(generated), globals)
  assert.throws(() => isolateGeneratedPrisma('unexpected Prisma output'), /layout/)
})

test('mismatched database prevents app startup and listening', async () => {
  const calls: string[] = []
  await assert.rejects(afterDatabasePreflight('wpc_test_20261212', async () => 'wpc', () => {
    calls.push('listen')
  }), /wpc_test_20261212/)
  assert.deepEqual(calls, [])
})

test('verified database starts only after the probe', async () => {
  const calls: string[] = []
  await afterDatabasePreflight('wpc_test_20261212', async () => {
    calls.push('probe')
    return 'wpc_test_20261212'
  }, () => calls.push('listen'))
  assert.deepEqual(calls, ['probe', 'listen'])
})

test('fixture scopes own only nonempty run-prefixed keys', () => {
  const a = createFixtureScope('planning')
  const b = createFixtureScope('planning')
  assert.notEqual(a.prefix, b.prefix)
  const own = `${a.prefix}PART`
  assert.equal(a.ownedKey(own), own)
  assert.throws(() => a.ownedKey(`${b.prefix}PART`))
  assert.throws(() => a.ownedKey(''))
  assert.throws(() => a.ownedKey(a.prefix))
})

test('cleanup skips empty setup and deletes only registered plans, in dependency order', async () => {
  const calls: Array<[string, unknown]> = []
  const delegate = (name: string) => ({ async deleteMany(args: unknown) { calls.push([name, args]) } })
  const db = {
    weeklyPlanReleaseSlot: delegate('release slots'),
    weeklyProductionPlanDay: delegate('days'),
    weeklyProductionPlanLine: delegate('lines'),
    weeklyProductionPlan: delegate('plans'),
  }
  const scope = createFixtureScope('planning')
  await cleanupWeeklyPlans(db, scope)
  assert.deepEqual(calls, [])
  assert.throws(() => scope.recordPlan(''))
  scope.recordPlan('own-a')
  scope.recordPlan('own-b')
  await cleanupWeeklyPlans(db, scope)
  assert.deepEqual(calls, [
    ['release slots', { where: { planDay: { line: { planId: { in: ['own-a', 'own-b'] } } } } }],
    ['days', { where: { line: { planId: { in: ['own-a', 'own-b'] } } } }],
    ['lines', { where: { planId: { in: ['own-a', 'own-b'] } } }],
    ['plans', { where: { id: 'own-b' } }],
    ['plans', { where: { id: 'own-a' } }],
  ])
})

test('shift cleanup restores retained fixture IDs and does not delete them', async () => {
  const updates: string[] = []
  const shift = { id: 'old-s1', name: 'S1', active: true, operatorCount: 0, maxOvertimeMinutes: 9 }
  const db = {
    shiftConfig: {
      findMany: async () => [shift],
      update: async ({ where, data }: { where: { id: string }; data: { maxOvertimeMinutes: number } }) => {
        updates.push(`${where.id}:${data.maxOvertimeMinutes}`)
      },
      create: async () => ({ id: 'fixture-s2' }),
      deleteMany: async ({ where }: { where: { id: string } }) => {
        assert.equal(where.id, 'fixture-s2')
        updates.push(`delete:${where.id}`)
      },
    },
  }
  const fixture = planningFixtures(db as unknown as PrismaClient)
  assert.deepEqual(await fixture.shifts(), ['old-s1', 'fixture-s2'])
  await fixture.restore()
  assert.deepEqual(updates, ['old-s1:200', 'delete:fixture-s2', 'old-s1:9'])
})

test('DB suite source contains no unfiltered Prisma deletes or raw cleanup DDL', () => {
  for (const directory of ['../db/', '../helpers/']) {
    const root = new URL(directory, import.meta.url)
    for (const name of readdirSync(root).filter((file) => file.endsWith('.ts'))) {
      const source = ts.createSourceFile(name, readFileSync(new URL(name, root), 'utf8'), ts.ScriptTarget.Latest, true)
      function inspect(node: ts.Node) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const method = node.expression.name.text
          if (method === 'deleteMany' || method === 'delete') {
            const [arg] = node.arguments
            assert.ok(arg && ts.isObjectLiteralExpression(arg), `${name}: ${method} must have an explicit filter`)
            const where = arg.properties.find((property) => property.name && property.name.getText(source) === 'where')
            assert.ok(where, `${name}: ${method} is missing where`)
            if (ts.isPropertyAssignment(where) && ts.isObjectLiteralExpression(where.initializer)) {
              assert.ok(where.initializer.properties.length, `${name}: ${method} has an empty where`)
            }
          }
        }
        if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
            /^\s*(DELETE\s+FROM|TRUNCATE|DROP\s+(TABLE|SCHEMA|DATABASE))\b/i.test(node.text)) {
          assert.fail(`${name}: raw cleanup query`)
        }
        ts.forEachChild(node, inspect)
      }
      inspect(source)
    }
  }
})
