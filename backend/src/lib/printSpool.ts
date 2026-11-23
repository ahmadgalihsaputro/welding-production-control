import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

export type SpoolRunner = (command: string, args: string[]) => Promise<void>

export class PrinterNotAllowedError extends Error {}

const execFileAsync = promisify(execFile)

const defaultRunner: SpoolRunner = async (command, args) => {
  await execFileAsync(command, args)
}

const allowedPrinters = new Set(['RICOH MP C4504', 'EPSON L360 Series'])

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

export async function spoolPngToPrinter(
  input: { printer: string; pngBase64: string },
  runner: SpoolRunner = defaultRunner,
): Promise<void> {
  if (!allowedPrinters.has(input.printer)) {
    throw new PrinterNotAllowedError('Printer is not allowed')
  }

  const pngPath = join(tmpdir(), `wpc-label-${randomUUID()}.png`)
  await writeFile(pngPath, Buffer.from(input.pngBase64, 'base64'))

  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Drawing',
    `$script:labelImage = [System.Drawing.Image]::FromFile(${psQuote(pngPath)})`,
    'try {',
    '  $doc = New-Object System.Drawing.Printing.PrintDocument',
    `  $doc.PrinterSettings.PrinterName = ${psQuote(input.printer)}`,
    '  if (-not $doc.PrinterSettings.IsValid) { throw \'Printer tidak tersedia\' }',
    '  $doc.add_PrintPage({',
    '    param($sender, $e)',
    '    $e.Graphics.DrawImage($script:labelImage, $e.MarginBounds)',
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
  } finally {
    await unlink(pngPath).catch(() => {})
  }
}
