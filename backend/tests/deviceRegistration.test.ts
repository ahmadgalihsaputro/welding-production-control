import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=wpc_audit'
process.env.JWT_SECRET ??= 'device-registration-test'

const { deviceSchema } = await import('../src/routes/users')

const printer = { name: 'Printer Line 1', type: 'Printer', location: 'Line 1' } as const

test('rejects a blank Windows printer name', () => {
  assert.equal(deviceSchema.safeParse({ ...printer, windowsPrinterName: '' }).success, false)
  assert.equal(deviceSchema.safeParse({ ...printer, windowsPrinterName: '   ' }).success, false)
})

test('trims a detected Windows printer name', () => {
  const parsed = deviceSchema.parse({ ...printer, windowsPrinterName: '  RICOH MP C4504  ' })
  assert.equal(parsed.windowsPrinterName, 'RICOH MP C4504')
})
