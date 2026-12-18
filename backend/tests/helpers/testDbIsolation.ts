import { readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import type { TestDatabaseTarget } from './testDbUrl.js'

export const TEST_JWT_SECRET = 'wpc-local-integration-test-secret'
const targetSlot = Symbol.for('wpc.integration.datasource')
export const isolatedPrismaMarker = Symbol.for('wpc.integration.prismaLoaded')

export function isolateGeneratedPrisma(source: string): string {
  const anchor = 'warnEnvConflicts({'
  if (!source.includes(anchor) || source.indexOf(anchor) !== source.lastIndexOf(anchor)) {
    throw new Error('Unrecognized Prisma client layout; DB test stopped.')
  }
  // Prisma 5 checks dotenv paths at module load, even with an explicit datasource.
  return source.replace(anchor, `
config.relativeEnvPaths = {};
config.inlineDatasources.db.url = {
  fromEnvVar: null, value: globalThis[Symbol.for('wpc.integration.datasource')]
};
globalThis[Symbol.for('wpc.integration.prismaLoaded')] = true;
${anchor}`)
}

export function installTestDbIsolation(target: TestDatabaseTarget) {
  const require = createRequire(import.meta.url)
  const generatedPath = require.resolve('.prisma/client/index.js')
  const generatedUrl = pathToFileURL(generatedPath).href
  const envUrl = new URL('../../src/config/env.ts', import.meta.url).href
  if (require.cache[generatedPath] || Reflect.has(globalThis, targetSlot)) {
    throw new Error('DB test harness must initialize before loading Prisma.')
  }

  Object.defineProperty(globalThis, targetSlot, { value: target.url })
  const envModule = `export const env = {
    nodeEnv: 'test', port: 0, host: '127.0.0.1', jwtSecret: ${JSON.stringify(TEST_JWT_SECRET)},
    jwtExpiresIn: '15m', refreshExpiresIn: '7d', corsOrigin: 'http://localhost:5173',
    databaseUrl: globalThis[Symbol.for('wpc.integration.datasource')]
  }`

  registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context)
      if (resolved.url === envUrl) {
        return { url: `data:text/javascript,${encodeURIComponent(envModule)}`, shortCircuit: true }
      }
      return resolved
    },
    load(url, context, nextLoad) {
      if (url !== generatedUrl) return nextLoad(url, context)
      return {
        format: 'commonjs',
        source: isolateGeneratedPrisma(readFileSync(generatedPath, 'utf8')),
        shortCircuit: true,
      }
    },
  })
}
