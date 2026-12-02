import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.DATABASE_URL ??= 'postgresql://postgres:123456@localhost:5432/wpc?schema=public'
process.env.JWT_SECRET ??= 'device-registration-test'

const { deviceSchema, deviceTypeIssues } = await import('../src/routes/users')

const printer = { name: 'Printer Line 1', type: 'Printer', location: 'Line 1' } as const

test('rejects a blank Windows printer name', () => {
  assert.equal(deviceSchema.safeParse({ ...printer, windowsPrinterName: '' }).success, false)
  assert.equal(deviceSchema.safeParse({ ...printer, windowsPrinterName: '   ' }).success, false)
})

test('trims a detected Windows printer name', () => {
  const parsed = deviceSchema.parse({ ...printer, windowsPrinterName: '  RICOH MP C4504  ' })
  assert.equal(parsed.windowsPrinterName, 'RICOH MP C4504')
})

test('a new printer requires a Windows printer name and connection type', () => {
  const issues = deviceTypeIssues('Printer', {}, null)
  assert.deepEqual(issues.map((issue) => issue.path).sort(), ['connectionType', 'windowsPrinterName'])

  assert.deepEqual(
    deviceTypeIssues('Printer', { windowsPrinterName: ' ZT230 ', connectionType: 'wired' }, null),
    [],
  )
})

test('an existing printer may be updated without resending its printer name', () => {
  assert.deepEqual(
    deviceTypeIssues('Printer', {}, { type: 'Printer', windowsPrinterName: 'ZT230' }),
    [],
  )
})

test('scanner pairing codes are rejected on printer devices', () => {
  const issues = deviceTypeIssues(
    'Printer',
    { pairingCode: 'SCN-ABCD1234', windowsPrinterName: 'ZT230', connectionType: 'wired' },
    null,
  )
  assert.deepEqual(issues.map((issue) => issue.path), ['pairingCode'])
})

test('non-printer devices cannot store printer-only fields', () => {
  const issues = deviceTypeIssues(
    'Scanner',
    { windowsPrinterName: 'ZT230', isDefault: true },
    null,
  )
  assert.deepEqual(issues.map((issue) => issue.path).sort(), ['isDefault', 'windowsPrinterName'])
})

test('a scanner keeps pairing code support', () => {
  assert.deepEqual(deviceTypeIssues('Scanner', { pairingCode: 'SCN-ABCD1234' }, null), [])
})
