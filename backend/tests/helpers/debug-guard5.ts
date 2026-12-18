import { installTestDbIsolation, isolatedPrismaMarker } from './testDbIsolation.js';
import { prepareTestDatabase } from './testDbUrl.js';

const target = prepareTestDatabase({ WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });

console.log('1. isolatedPrismaMarker:', isolatedPrismaMarker);
console.log('2. Symbol.for("wpc.integration.prismaLoaded"):', Symbol.for('wpc.integration.prismaLoaded'));
console.log('3. Are they same?:', isolatedPrismaMarker === Symbol.for('wpc.integration.prismaLoaded'));

installTestDbIsolation(target);

console.log('4. After installTestDbIsolation, globalThis[isolatedPrismaMarker]:', Reflect.get(globalThis, isolatedPrismaMarker));

const { PrismaClient } = await import('@prisma/client');
console.log('5. Imported PrismaClient');
console.log('6. isolatedPrismaMarker value:', Reflect.get(globalThis, isolatedPrismaMarker));
console.log('7. Symbol.for value:', Reflect.get(globalThis, Symbol.for('wpc.integration.prismaLoaded')));