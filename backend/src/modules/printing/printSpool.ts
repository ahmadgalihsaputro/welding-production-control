import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { LabelSize, PrintMode } from '../../shared/printingSettings.js'
import { PrinterNotReadyError } from './printRegistration.js'

export type SpoolRunner = (command: string, args: string[]) => Promise<void>
export type CommandOutputRunner = (command: string, args: string[]) => Promise<{ stdout: string }>

const execFileAsync = promisify(execFile)

const defaultRunner: SpoolRunner = async (command, args) => {
  await execFileAsync(command, args)
}

const defaultOutputRunner: CommandOutputRunner = async (command, args) => {
  const { stdout } = await execFileAsync(command, args)
  return { stdout }
}

export async function listWindowsPrinters(
  runner: CommandOutputRunner = defaultOutputRunner,
): Promise<string[]> {
  const { stdout } = await runner('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    'Get-Printer | Select-Object -ExpandProperty Name',
  ])
  return stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

export function paperSizeFor(size: LabelSize): { width: number; height: number } {
  const [widthMm, heightMm] = size.split('x').map(Number)
  return {
    width: Math.round(widthMm / 25.4 * 100),
    height: Math.round(heightMm / 25.4 * 100),
  }
}

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

// Windows still spools jobs into an offline queue, so check the printer itself before printing.
function printerReadyCheckLines(printer: string): string[] {
  return [
    `  $printerState = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq ${psQuote(printer)} } | Select-Object -First 1`,
    "  if (-not $printerState) { throw 'WPC_PRINTER_UNAVAILABLE' }",
    "  if ($printerState.WorkOffline -or $printerState.PrinterStatus -eq 7 -or $printerState.ExtendedPrinterStatus -in 7, 9, 11, 19, 23) { throw 'WPC_PRINTER_OFFLINE' }",
  ]
}

function commandOutput(error: unknown): string {
  if (!error || typeof error !== 'object') return String(error ?? '')
  const value = error as { message?: unknown; stdout?: unknown; stderr?: unknown }
  return [value.message, value.stdout, value.stderr]
    .filter((part): part is string => typeof part === 'string')
    .join('\n')
}

function toPrinterNotReadyError(printer: string, error: unknown): Error {
  const output = commandOutput(error)
  if (!output.includes('WPC_PRINTER_')) return error instanceof Error ? error : new Error(String(error))
  if (output.includes('WPC_PRINTER_UNAVAILABLE')) {
    return new PrinterNotReadyError(`Printer ${printer} tidak ditemukan di Windows. Periksa pendaftaran printer.`)
  }
  return new PrinterNotReadyError(
    `Printer ${printer} sedang offline atau tidak terhubung. Periksa kabel/koneksi printer lalu coba lagi.`,
  )
}

// Sends a real page through the Windows spooler. Success means the job was spooled, not that paper came out.
export async function printTestPageToPrinter(
  printer: string,
  runner: SpoolRunner = defaultRunner,
): Promise<void> {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    ...printerReadyCheckLines(printer),
    '  Add-Type -AssemblyName System.Drawing',
    '  $doc = New-Object System.Drawing.Printing.PrintDocument',
    `  $doc.PrinterSettings.PrinterName = ${psQuote(printer)}`,
    "  if (-not $doc.PrinterSettings.IsValid) { throw 'Printer tidak tersedia' }",
    '  $doc.add_PrintPage({',
    '    param($sender, $e)',
    "    $title = New-Object System.Drawing.Font('Arial', 18, [System.Drawing.FontStyle]::Bold)",
    "    $body = New-Object System.Drawing.Font('Arial', 12)",
    "    $e.Graphics.DrawString('WPC TEST PRINT', $title, [System.Drawing.Brushes]::Black, 40, 40)",
    "    $e.Graphics.DrawString((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $body, [System.Drawing.Brushes]::Black, 40, 90)",
    `    $e.Graphics.DrawString(${psQuote(printer)}, $body, [System.Drawing.Brushes]::Black, 40, 120)`,
    '    $e.HasMorePages = $false',
    '    $title.Dispose()',
    '    $body.Dispose()',
    '  })',
    '  $doc.Print()',
    '  $doc.Dispose()',
  ].join('\n')

  try {
    await runner('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
  } catch (error) {
    const mapped = toPrinterNotReadyError(printer, error)
    if (mapped instanceof PrinterNotReadyError) throw mapped
    throw error
  }
}

export interface SpoolInput {
  printer: string
  pngBase64: string
  labelSize?: LabelSize
  copies?: number
  printMode?: PrintMode
}

export async function spoolPngToPrinter(
  input: SpoolInput,
  runner: SpoolRunner = defaultRunner,
): Promise<void> {
  const labelSize = input.labelSize ?? '100x150'
  const printMode = input.printMode ?? 'thermal_single'
  const copies = Math.min(10, Math.max(1, input.copies ?? 1))
  const paper = paperSizeFor(labelSize)
  const paperScript = printMode === 'a4_4up'
    ? [
        '  $a4Form = $doc.PrinterSettings.PaperSizes | Where-Object { $_.Kind -eq [System.Drawing.Printing.PaperKind]::A4 } | Select-Object -First 1',
        '  if ($a4Form) {',
        '    $doc.DefaultPageSettings.PaperSize = $a4Form',
        '  } else {',
        "    $paper = New-Object System.Drawing.Printing.PaperSize('WPC A4', 827, 1169)",
        '    $doc.DefaultPageSettings.PaperSize = $paper',
        '  }',
      ]
    : [
        `  $paper = New-Object System.Drawing.Printing.PaperSize('WPC Label', ${paper.width}, ${paper.height})`,
        '  $doc.DefaultPageSettings.PaperSize = $paper',
      ]

  const pngPath = join(tmpdir(), `wpc-label-${randomUUID()}.png`)
  await writeFile(pngPath, Buffer.from(input.pngBase64, 'base64'))

  const script = [
    "$ErrorActionPreference = 'Stop'",
    ...printerReadyCheckLines(input.printer),
    'Add-Type -AssemblyName System.Drawing',
    `$script:labelImage = [System.Drawing.Image]::FromFile(${psQuote(pngPath)})`,
    'try {',
    '  $doc = New-Object System.Drawing.Printing.PrintDocument',
    `  $doc.PrinterSettings.PrinterName = ${psQuote(input.printer)}`,
    '  if (-not $doc.PrinterSettings.IsValid) { throw \'Printer tidak tersedia\' }',
    ...paperScript,
    '  $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)',
    `  $doc.PrinterSettings.Copies = ${copies}`,
    '  $doc.add_PrintPage({',
    '    param($sender, $e)',
    '    $e.Graphics.DrawImage($script:labelImage, $e.PageBounds)',
    '    $e.HasMorePages = $false',
    '  })',
    '  $doc.Print()',
    '  $doc.Dispose()',
    '}',
    'finally {',
    '  $script:labelImage.Dispose()',
    '}',
  ].join('\n')

  try {
    await runner('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
  } catch (error) {
    const mapped = toPrinterNotReadyError(input.printer, error)
    if (mapped instanceof PrinterNotReadyError) throw mapped
    throw error
  } finally {
    await unlink(pngPath).catch(() => {})
  }
}
