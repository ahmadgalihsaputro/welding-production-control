import { createRequire, registerHooks } from 'module';
import { pathToFileURL } from 'url';
import { readFileSync } from 'fs';

const require2 = createRequire(import.meta.url);
const generatedPath = require2.resolve('.prisma/client/index.js');
const generatedUrl = pathToFileURL(generatedPath).href;
const envUrl = new URL('../../src/config/env.ts', import.meta.url).href;

console.log('1. generatedUrl:', generatedUrl);
console.log('2. envUrl:', envUrl);

function isolateGeneratedPrisma(source) {
  const anchor = 'warnEnvConflicts({';
  if (!source.includes(anchor) || source.indexOf(anchor) !== source.lastIndexOf(anchor)) {
    throw new Error('Unrecognized Prisma client layout; DB test stopped.');
  }
  return source.replace(anchor, `
config.relativeEnvPaths = {};
config.inlineDatasources.db.url = {
  fromEnvVar: null, value: globalThis[Symbol.for('wpc.integration.datasource')]
};
globalThis[Symbol.for('wpc.integration.prismaLoaded')] = true;
${anchor}`);
}

// Install hooks - exactly like installTestDbIsolation
console.log('3. Installing hooks...');
Object.defineProperty(globalThis, Symbol.for('wpc.integration.datasource'), { value: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });

registerHooks({
    resolve(specifier, context, nextResolve) {
        const resolved = nextResolve(specifier, context);
        if (resolved.url === envUrl) {
            console.log('4. INTERCEPTED env.ts');
            return { url: `data:text/javascript,export const env = { nodeEnv: 'test', port: 0, host: '127.0.0.1', jwtSecret: 'wpc-local-integration-test-secret', jwtExpiresIn: '15m', refreshExpiresIn: '7d', corsOrigin: 'http://localhost:5173', databaseUrl: globalThis[Symbol.for('wpc.integration.datasource')} }`, shortCircuit: true };
        }
        return resolved;
    },
    load(url, context, nextLoad) {
        if (url === generatedUrl) {
            console.log('5. INTERCEPTED Prisma client');
            const source = readFileSync(generatedPath, 'utf8');
            const modified = isolateGeneratedPrisma(source);
            return { format: 'commonjs', source: modified, shortCircuit: true };
        }
        return nextLoad(url, context);
    },
});

console.log('6. Hooks installed, importing Prisma...');
const { PrismaClient } = await import('@prisma/client');
console.log('7. Imported PrismaClient');
console.log('8. isolatedPrismaMarker:', Reflect.get(globalThis, Symbol.for('wpc.integration.prismaLoaded')));

// Now test with the same pattern as testDbGuard
const probe = new PrismaClient({ datasourceUrl: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });
try {
  const rows = await probe.$queryRaw`SELECT current_database() AS name`
  console.log('9. current_database:', rows[0]?.name);
} finally {
  await probe.$disconnect()
}