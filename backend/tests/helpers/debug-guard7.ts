import { installTestDbIsolation, isolatedPrismaMarker } from './testDbIsolation.js';
import { prepareTestDatabase } from './testDbUrl.js';

const target = prepareTestDatabase({ WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });

console.log('1. Before installTestDbIsolation');
installTestDbIsolation(target);
console.log('2. After installTestDbIsolation');

// Now check if hooks are properly registered by trying to resolve
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
const require2 = createRequire(import.meta.url);
const generatedPath = require2.resolve('.prisma/client/index.js');
const generatedUrl = pathToFileURL(generatedPath).href;
console.log('3. generatedUrl:', generatedUrl);

// Now try to import
console.log('4. Importing Prisma...');
const { PrismaClient } = await import('@prisma/client');
console.log('5. Imported PrismaClient');
console.log('6. isolatedPrismaMarker:', Reflect.get(globalThis, isolatedPrismaMarker));