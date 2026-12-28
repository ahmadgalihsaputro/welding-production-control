import assert from 'node:assert/strict'
import { test } from 'node:test'
import { paperSizeFor, printTestPageToPrinter, spoolPngToPrinter } from '../../src/modules/printing/printSpool'
import { PrinterNotReadyError } from '../../src/modules/printing/printRegistration'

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

test('uses the driver A4 form in four-up mode', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=', printMode: 'a4_4up' },
    async (_command, args) => { calls.push({ command: _command, args }) },
  )
  const script = calls[0].args[3]
  assert.ok(script.includes('PrinterSettings.PaperSizes'))
  assert.ok(script.includes('[System.Drawing.Printing.PaperKind]::A4'))
  assert.ok(script.includes('827, 1169'))
  assert.equal(script.includes("New-Object System.Drawing.Printing.PaperSize('WPC Label'"), false)
})

test('keeps the label paper size in thermal mode', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await spoolPngToPrinter(
    { printer: 'RICOH MP C4504', pngBase64: 'iVBORw0KGgo=', printMode: 'thermal_single', labelSize: '100x150' },
    async (_command, args) => { calls.push({ command: _command, args }) },
  )
  assert.ok(calls[0].args[3].includes("New-Object System.Drawing.Printing.PaperSize('WPC Label', 394, 591)"))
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

test('rejects an offline Windows printer before spooling a label', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await assert.rejects(
    () => spoolPngToPrinter(
      { printer: 'EPSON L360 Series', pngBase64: 'iVBORw0KGgo=' },
      async (command, args) => {
        calls.push({ command, args })
        throw new Error('Command failed: WPC_PRINTER_OFFLINE')
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof PrinterNotReadyError)
      assert.match(error.message, /offline atau tidak terhubung/)
      return true
    },
  )
  const script = calls[0].args[3]
  assert.ok(script.includes('Get-CimInstance Win32_Printer'))
  assert.ok(script.includes('$printerState.WorkOffline'))
  assert.ok(script.includes("throw 'WPC_PRINTER_OFFLINE'"))
  assert.equal(script.includes("throw 'WPC_PRINTER_OFFLINE'"), true)
  assert.ok(script.indexOf('WPC_PRINTER_OFFLINE') < script.indexOf('$doc.Print()'))
})

test('rejects a printer missing from Windows spooler registration', async () => {
  await assert.rejects(
    () => spoolPngToPrinter(
      { printer: 'EPSON L360 Series', pngBase64: 'iVBORw0KGgo=' },
      async () => { throw new Error('WPC_PRINTER_UNAVAILABLE') },
    ),
    (error: unknown) => {
      assert.ok(error instanceof PrinterNotReadyError)
      assert.match(error.message, /tidak ditemukan di Windows/)
      return true
    },
  )
})

test('sends a real test page to the exact Windows printer', async () => {
  const calls: Array<{ command: string; args: string[] }> = []
  await printTestPageToPrinter('Zebra ZT230', async (command, args) => { calls.push({ command, args }) })
  assert.equal(calls.length, 1)
  const script = calls[0].args[3]
  assert.ok(calls[0].args.join(' ').includes('Zebra ZT230'))
  assert.ok(script.includes('add_PrintPage('))
  assert.ok(script.includes('WPC TEST PRINT'))
  assert.ok(script.includes("if (-not $doc.PrinterSettings.IsValid) { throw 'Printer tidak tersedia' }"))
  assert.ok(script.includes('Get-CimInstance Win32_Printer'))
  assert.ok(script.indexOf('WPC_PRINTER_OFFLINE') < script.indexOf('$doc.Print()'))
})

test('maps thermal sizes from millimetres to hundredths of an inch', () => {
  assert.deepEqual(paperSizeFor('58x80'), { width: 228, height: 315 })
  assert.deepEqual(paperSizeFor('100x130'), { width: 394, height: 512 })
  assert.deepEqual(paperSizeFor('110x140'), { width: 433, height: 551 })
  assert.deepEqual(paperSizeFor('100x150'), { width: 394, height: 591 })
  assert.deepEqual(paperSizeFor('80x100'), { width: 315, height: 394 })
  assert.deepEqual(paperSizeFor('60x80'), { width: 236, height: 315 })
})
