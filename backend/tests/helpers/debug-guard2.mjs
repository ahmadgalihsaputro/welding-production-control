import { createRequire, registerHooks } from 'module';
import { pathToFileURL } from 'url';
import { readFileSync } from 'fs';

const require2 = createRequire(import.meta.url);
const generatedPath = require2.resolve('.prisma/client/index.js');
const generatedUrl = pathToFileURL(generatedPath).href;
const envUrl = new URL('../../src/config/env.ts', import.meta.url).href;

console.log('generatedUrl:', generatedUrl);
console.log('envUrl:', envUrl);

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

// Install hooks
registerHooks({
    resolve(specifier, context, nextResolve) {
        const resolved = nextResolve(specifier, context);
        console.log('resolve:', specifier, '->', resolved.url);
        if (resolved.url === envUrl) {
            console.log('INTERCEPTED env.ts');
            return { url: `data:text/javascript,export const env = { nodeEnv: 'test', databaseUrl: globalThis[Symbol.for('wpc.integration.datasource')} }`, shortCircuit: true };
        }
        return resolved;
    },
    load(url, context, nextLoad) {
        if (url === generatedUrl) {
            console.log('INTERCEPTED Prisma client');
            const source = readFileSync(generatedPath, 'utf8');
            const modified = isolateGeneratedPrisma(source);
            return { format: 'commonjs', source: modified, shortCircuit: true };
        }
        return nextLoad(url, context);
    },
});

Object.defineProperty(globalThis, Symbol.for('wpc.integration.datasource'), { value: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });

console.log('Importing Prisma...');
const { PrismaClient } = await import('@prisma/client');
console.log('Imported PrismaClient');
console.log('isolatedPrismaMarker:', Reflect.get(globalThis, Symbol.for('wpc.integration.prismaLoaded')));