import type { PrintingSettings } from './settingsApi'

export type LabelSize = PrintingSettings['labelSize']
export type LabelMedia = LabelSize | 'a4_cell'

export const LABEL_IMAGE_SIZES: Record<LabelMedia, { width: number; height: number }> = {
  '100x150': { width: 900, height: 1350 },
  '80x100': { width: 900, height: 1125 },
  '60x80': { width: 900, height: 1200 },
  'a4_cell': { width: 900, height: 1273 },
}

export const LABEL_PHYSICAL_MM: Record<LabelMedia, { width: number; height: number }> = {
  '100x150': { width: 100, height: 150 },
  '80x100': { width: 80, height: 100 },
  '60x80': { width: 60, height: 80 },
  'a4_cell': { width: 105, height: 148.5 },
}

export function labelImageSize(media: LabelMedia): { width: number; height: number } {
  return LABEL_IMAGE_SIZES[media]
}
