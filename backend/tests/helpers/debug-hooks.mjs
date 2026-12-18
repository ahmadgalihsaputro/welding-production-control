import { createRequire, registerHooks } from 'module';
import { pathToFileURL } from 'url';

const require2 = createRequire(import.meta.url);
const generatedPath = require2.resolve('.prisma/client/index.js');
const generatedUrl = pathToFileURL(generatedPath).href;

console.log('generatedPath:', generatedPath);
console.log('generatedUrl:', generatedUrl);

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
            return { format: 'commonjs', source: '// intercepted', shortCircuit: true };
        }
        return nextLoad(url, context);
    },
});

// Now import @prisma/client
const { PrismaClient } = await import('@prisma/client');
console.log('Imported PrismaClient');