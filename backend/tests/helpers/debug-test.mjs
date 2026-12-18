import { createRequire, registerHooks } from 'module';
import { pathToFileURL } from 'url';
import { readFileSync } from 'fs';

const require2 = createRequire(import.meta.url);
const generatedPath = require2.resolve('.prisma/client/index.js');
const generatedUrl = pathToFileURL(generatedPath).href;

console.log('generatedPath:', generatedPath);
console.log('generatedUrl:', generatedUrl);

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

// Install hooks BEFORE anything else
console.log('Registering hooks...');
registerHooks({
    resolve(specifier, context, nextResolve) {
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        if (url === generatedUrl) {
            console.log('INTERCEPTED!');
            const source = readFileSync(generatedPath, 'utf8');
            const modified = isolateGeneratedPrisma(source);
            return { format: 'commonjs', source: modified, shortCircuit: true };
        }
        return nextLoad(url, context);
    },
});

console.log('Hooks registered, importing Prisma...');
const { PrismaClient } = await import('@prisma/client');
console.log('Imported PrismaClient');
console.log('isolatedPrismaMarker:', Reflect.get(globalThis, Symbol.for('wpc.integration.prismaLoaded')));

// Now test with the same pattern as testDbGuard
Object.defineProperty(globalThis, Symbol.for('wpc.integration.datasource'), { value: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });

const probe = new PrismaClient({ datasourceUrl: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });
try {
  const rows = await probe.$queryRaw`SELECT current_database() AS name`
  console.log('current_database:', rows[0]?.name);
} finally {
  await probe.$disconnect()
}