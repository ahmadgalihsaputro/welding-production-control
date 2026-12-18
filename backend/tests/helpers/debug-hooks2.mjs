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

// Install hooks
registerHooks({
    resolve(specifier, context, nextResolve) {
        console.log('resolve:', specifier);
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        console.log('load:', url);
        if (url === generatedUrl) {
            console.log('INTERCEPTED!');
            const source = readFileSync(generatedPath, 'utf8');
            const modified = isolateGeneratedPrisma(source);
            return { format: 'commonjs', source: modified, shortCircuit: true };
        }
        return nextLoad(url, context);
    },
});

// Now import @prisma/client
const { PrismaClient } = await import('@prisma/client');
console.log('Imported PrismaClient');
console.log('isolatedPrismaMarker:', Reflect.get(globalThis, Symbol.for('wpc.integration.prismaLoaded')));