import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spoolPngToPrinter } from '../src/lib/printSpool'

test('rejects an unlisted printer before running a command', async () => {
  let called = false
  await assert.rejects(
    spoolPngToPrinter(
      { printer: 'Microsoft Print to PDF', pngBase64: 'iVBORw0KGgo=' },
      async () => { called = true },
    ),
    /Printer is not allowed/,
  )
  assert.equal(called, false)
})

test('spools an allowed printer with an exact printer name', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=' },
    async (command, args) => { calls.push({ command, args }) },
  )
  assert.equal(calls.length, 1)
  assert.ok(calls[0].args.join(' ').includes('RICOH MP C4504'))
})
