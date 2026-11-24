export const LABEL_WIDTH_OPTIONS = [58, 80, 100, 110] as const
export const LABEL_HEIGHT_OPTIONS = [80, 100, 130, 140] as const

const ALLOWED_LABEL_WIDTHS_MM = [58, 60, 80, 100, 110] as const
const ALLOWED_LABEL_HEIGHTS_MM = [80, 100, 130, 140, 150] as const

type AllowedLabelSize = `${typeof ALLOWED_LABEL_WIDTHS_MM[number]}x${typeof ALLOWED_LABEL_HEIGHTS_MM[number]}`

export const ALLOWED_LABEL_SIZES = ALLOWED_LABEL_WIDTHS_MM.flatMap((width) =>
  ALLOWED_LABEL_HEIGHTS_MM.map((height) => `${width}x${height}`),
) as unknown as [AllowedLabelSize, ...AllowedLabelSize[]]

export type LabelSize = (typeof ALLOWED_LABEL_SIZES)[number]
export type LabelMedia = LabelSize | 'a4_cell'

export function parseLabelSize(size: LabelSize): { width: number; height: number } {
  const [width, height] = size.split('x').map(Number)
  return { width, height }
}

export function composeLabelSize(width: number, height: number): string {
  return `${width}x${height}`
}

export function centerOffsetPx(width: number, scale: number): number {
  return (width - width * scale) / 2
}

function imageSizeFor(size: LabelSize): { width: number; height: number } {
  const { width, height } = parseLabelSize(size)
  return { width: 900, height: Math.round(900 * height / width) }
}

export const LABEL_IMAGE_SIZES: Record<LabelMedia, { width: number; height: number }> = {
  ...Object.fromEntries(ALLOWED_LABEL_SIZES.map((size) => [size, imageSizeFor(size)])),
  'a4_cell': { width: 900, height: 1273 },
} as Record<LabelMedia, { width: number; height: number }>

export const LABEL_PHYSICAL_MM: Record<LabelMedia, { width: number; height: number }> = {
  ...Object.fromEntries(ALLOWED_LABEL_SIZES.map((size) => [size, parseLabelSize(size)])),
  'a4_cell': { width: 105, height: 148.5 },
} as Record<LabelMedia, { width: number; height: number }>

export function labelImageSize(media: LabelMedia): { width: number; height: number } {
  return LABEL_IMAGE_SIZES[media]
}
