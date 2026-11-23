import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

test('device form exposes detected Windows printer names', () => {
  const devicesPage = source('../src/pages/users/DevicesPage.tsx')
  assert.ok(devicesPage.includes('listWindowsPrinters'), 'DevicesPage must load detected printers')
  assert.ok(devicesPage.includes('id="device-windows-printer"'), 'Printer form must render the Windows printer select')
  assert.ok(devicesPage.includes('windowsPrinterName'), 'Printer form must store the selected Windows printer name')
})

test('device and printing APIs expose Windows printer fields', () => {
  const masterApi = source('../src/lib/masterApi.ts')
  assert.ok(masterApi.includes('windowsPrinterName: string | null'), 'DeviceRecord must expose windowsPrinterName')

  const printingApi = source('../src/lib/printingApi.ts')
  assert.ok(printingApi.includes('export async function listWindowsPrinters'), 'printingApi must expose printer detection')
})
