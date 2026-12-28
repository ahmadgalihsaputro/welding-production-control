export class PrintDeviceNotAllowedError extends Error {}
export class PrinterNotReadyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PrinterNotReadyError'
  }
}

export function requirePrintDevice(
  device: { type: string; status: string; windowsPrinterName: string | null } | null,
): string {
  if (
    !device ||
    device.type !== 'Printer' ||
    device.status !== 'online' ||
    !device.windowsPrinterName?.trim()
  ) {
    throw new PrintDeviceNotAllowedError('Printer tidak terdaftar atau tidak online')
  }
  return device.windowsPrinterName
}
