import { installTestDbIsolation, isolatedPrismaMarker } from './testDbIsolation.js';
import { prepareTestDatabase } from './testDbUrl.js';

const target = prepareTestDatabase({ WPC_TEST_DB: '1', WPC_TEST_DATABASE_URL: 'postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public' });
installTestDbIsolation(target);

console.log('After installTestDbIsolation, importing Prisma...');
const { PrismaClient } = await import('@prisma/client');
console.log('Imported PrismaClient');
console.log('isolatedPrismaMarker:', Reflect.get(globalThis, isolatedPrismaMarker));

const probe = new PrismaClient({ datasourceUrl: target.url });
try {
  const rows = await probe.$queryRaw`SELECT current_database() AS name`
  console.log('current_database:', rows[0]?.name);
} finally {
  await probe.$disconnect()
}