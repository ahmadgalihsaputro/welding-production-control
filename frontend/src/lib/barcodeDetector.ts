// Native-only QR detection; no polyfill, no new dependency.

export interface DetectedBarcode {
  rawValue: string
  format?: string
}

interface BarcodeDetectorLike {
  detect(source: unknown): Promise<DetectedBarcode[]>
}

type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike

declare const BarcodeDetector: BarcodeDetectorConstructor | undefined

export function isBarcodeDetectorSupported(): boolean {
  return typeof BarcodeDetector !== 'undefined'
}

export async function detectQrFromStream(video: HTMLVideoElement): Promise<string | null> {
  if (!isBarcodeDetectorSupported() || !BarcodeDetector) return null
  const detector = new BarcodeDetector({ formats: ['qr_code'] })
  const barcodes = await detector.detect(video)
  const match = barcodes.find((barcode) => typeof barcode.rawValue === 'string' && barcode.rawValue.length > 0)
  return match ? match.rawValue : null
}
