import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listWindowsPrinters } from '../../src/modules/printing/printSpool'

test('lists Windows printers from PowerShell output', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  const names = await listWindowsPrinters(async (command, args) => {
    calls.push({ command, args })
    return { stdout: 'RICOH MP C4504\r\nEPSON L360 Series\r\n' }
  })
  assert.deepEqual(names, ['RICOH MP C4504', 'EPSON L360 Series'])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].command, 'powershell.exe')
  assert.ok(calls[0].args.join(' ').includes('Get-Printer'))
})

test('returns an empty list when no printer is found', async () => {
  const names = await listWindowsPrinters(async () => ({ stdout: '' }))
  assert.deepEqual(names, [])
})
