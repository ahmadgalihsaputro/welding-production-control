$env:WPC_TEST_DB = "1"
$env:WPC_TEST_DATABASE_URL = "postgresql://postgres:123456@localhost:5432/wpc_test_20261212?schema=public"
node --experimental-test-coverage --test tests/helpers/printTestDb.ts