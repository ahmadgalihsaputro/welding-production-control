import type { PrintingSettings } from './settingsApi'

export type LabelSize = PrintingSettings['labelSize']

export const LABEL_IMAGE_SIZES: Record<LabelSize, { width: number; height: number }> = {
  '100x150': { width: 900, height: 1350 },
  '80x100': { width: 900, height: 1125 },
  '60x80': { width: 900, height: 1200 },
}

export function labelImageSize(labelSize: LabelSize): { width: number; height: number } {
  return LABEL_IMAGE_SIZES[labelSize]
}
