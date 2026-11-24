import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spoolPngToPrinter } from '../src/lib/printSpool'

test('does not reject a printer by name alone', async () => {
  let called = false
  await spoolPngToPrinter(
    { printer: 'Microsoft Print to PDF', pngBase64: 'iVBORw0KGgo=' },
    async () => { called = true },
  )
  assert.equal(called, true)
})

test('spools an exact printer name with the add_PrintPage handler', async () => {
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

test('applies label size and copies from printing settings', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    {
      printer: 'EPSON L360 Series',
      pngBase64: 'iVBORw0KGgo=',
      labelSize: '60x80',
      copies: 2,
    },
    async (command, args) => { calls.push({ command, args }) },
  )
  const script = calls[0].args[3]
  assert.ok(script.includes("PaperSize('WPC Label', 236, 315)"), 'script must set the mapped paper size')
  assert.ok(script.includes('$doc.PrinterSettings.Copies = 2'), 'script must set the copy count')
})

test('prints to the full page without default inch margins', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=', labelSize: '60x80' },
    async (_command, args) => { calls.push({ command: _command, args }) },
  )
  const script = calls[0].args[3]
  assert.equal(script.includes('System.Drawing.Printing.Margins(0, 0, 0, 0)'), true)
  assert.equal(script.includes('DrawImage($script:labelImage, $e.PageBounds)'), true)
  assert.equal(script.includes('$e.MarginBounds'), false)
})

test('clamps copies to the allowed range', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'EPSON L360 Series', pngBase64: 'iVBORw0KGgo=', copies: 99 },
    async (command, args) => { calls.push({ command, args }) },
  )
  assert.ok(calls[0].args[3].includes('$doc.PrinterSettings.Copies = 10'))
})
