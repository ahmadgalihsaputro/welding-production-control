import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PrinterNotAllowedError, spoolPngToPrinter } from '../src/lib/printSpool'

test('rejects an unlisted printer before running a command', async () => {
  let called = false
  await assert.rejects(
    spoolPngToPrinter(
      { printer: 'Microsoft Print to PDF', pngBase64: 'iVBORw0KGgo=' },
      async () => { called = true },
    ),
    (error: unknown) => error instanceof PrinterNotAllowedError && /Printer is not allowed/.test((error as Error).message),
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

  const script = calls[0].args[3]
  assert.deepEqual(
    {
      usesAddPrintPage: script.includes('add_PrintPage('),
      usesPlusEquals: script.includes('PrintPage +='),
      hasDoubleQuote: script.includes('"'),
    },
    {
      usesAddPrintPage: true,
      usesPlusEquals: false,
      hasDoubleQuote: false,
    },
  )
})
