import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { LabelSize, PrintMode } from './printingSettings.js'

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

const paperSizes: Record<LabelSize, { width: number; height: number }> = {
  '100x150': { width: 394, height: 591 },
  '80x100': { width: 315, height: 394 },
  '60x80': { width: 236, height: 315 },
}

export function paperSizeFor(size: LabelSize): { width: number; height: number } {
  return paperSizes[size]
}

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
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
  } finally {
    await unlink(pngPath).catch(() => {})
  }
}
