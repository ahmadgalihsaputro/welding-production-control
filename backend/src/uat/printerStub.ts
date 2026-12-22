import type { SpoolInput } from '../modules/printing/printSpool.js'

export type UatPrinterStubOutcome = 'accepted' | 'failed' | 'unknown'

const configuredOutcome = process.env.WPC_UAT_PRINT_STUB_OUTCOME
if (
  configuredOutcome !== undefined &&
  configuredOutcome !== 'accepted' &&
  configuredOutcome !== 'failed' &&
  configuredOutcome !== 'unknown'
) {
  throw new Error('WPC_UAT_PRINT_STUB_OUTCOME must be accepted, failed, or unknown.')
}

let outcome: UatPrinterStubOutcome = configuredOutcome ?? 'accepted'
let spoolCallCount = 0

export function setUatPrinterStubOutcome(next: UatPrinterStubOutcome): void {
  outcome = next
}

export function getUatPrinterStubCallCount(): number {
  return spoolCallCount
}

export function resetUatPrinterStub(): void {
  outcome = 'accepted'
  spoolCallCount = 0
}

export async function listWindowsPrinters(): Promise<string[]> {
  return ['WPC UAT Printer']
}

export async function printTestPageToPrinter(_printer: string): Promise<void> {}

export async function spoolPngToPrinter(_input: SpoolInput): Promise<void> {
  spoolCallCount += 1
  if (outcome !== 'accepted') throw new Error(`UAT printer stub: ${outcome}`)
}
