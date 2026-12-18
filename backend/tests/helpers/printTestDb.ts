// Print only the guarded database identity; credentials stay inside the harness.
const { TEST_DB } = await import('./testDbGuard.js')
console.log(`[preflight] current_database()=${TEST_DB.name}, host=${TEST_DB.host}, port=${TEST_DB.port}`)
