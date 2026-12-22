import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PrintDeviceNotAllowedError, requirePrintDevice } from '../../src/modules/printing/printRegistration'

const printer = {
  type: 'Printer',
  status: 'online',
  windowsPrinterName: 'RICOH MP C4504',
}

test('returns the Windows printer name for an online registered printer', () => {
  assert.equal(requirePrintDevice(printer), 'RICOH MP C4504')
})

test('rejects a missing device', () => {
  assert.throws(() => requirePrintDevice(null), PrintDeviceNotAllowedError)
})

test('rejects a device that is not a printer', () => {
  assert.throws(() => requirePrintDevice({ ...printer, type: 'Scanner' }), PrintDeviceNotAllowedError)
})

test('rejects an offline printer', () => {
  assert.throws(() => requirePrintDevice({ ...printer, status: 'offline' }), PrintDeviceNotAllowedError)
})

test('rejects a printer without a Windows printer name', () => {
  assert.throws(() => requirePrintDevice({ ...printer, windowsPrinterName: null }), PrintDeviceNotAllowedError)
  assert.throws(() => requirePrintDevice({ ...printer, windowsPrinterName: '' }), PrintDeviceNotAllowedError)
})
