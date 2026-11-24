import { z } from 'zod'
import { prisma } from './prisma.js'

export const ALLOWED_LABEL_WIDTHS_MM = [58, 60, 80, 100, 110] as const
export const ALLOWED_LABEL_HEIGHTS_MM = [80, 100, 130, 140, 150] as const

type AllowedLabelSize = `${typeof ALLOWED_LABEL_WIDTHS_MM[number]}x${typeof ALLOWED_LABEL_HEIGHTS_MM[number]}`

export const ALLOWED_LABEL_SIZES = ALLOWED_LABEL_WIDTHS_MM.flatMap((width) =>
  ALLOWED_LABEL_HEIGHTS_MM.map((height) => `${width}x${height}`),
) as unknown as [AllowedLabelSize, ...AllowedLabelSize[]]

export type LabelSize = (typeof ALLOWED_LABEL_SIZES)[number]
export type PrintMode = 'a4_4up' | 'thermal_single'

export const printingSettingsSchema = z.object({
  autoPrint: z.boolean(),
  labelSize: z.enum(ALLOWED_LABEL_SIZES),
  copies: z.number().int().min(1).max(10),
  symbology: z.enum(['code128', 'qr', 'both']),
  dpi: z.enum(['203', '300']),
  printMode: z.enum(['a4_4up', 'thermal_single']).default('a4_4up'),
})

export const defaultPrintingSettings = {
  autoPrint: true,
  labelSize: '100x150' as const,
  copies: 1,
  symbology: 'code128' as const,
  dpi: '203' as const,
  printMode: 'a4_4up' as const,
}

export function readPrintingSettings(value: unknown) {
  const parsed = printingSettingsSchema.safeParse(value)
  return parsed.success ? parsed.data : defaultPrintingSettings
}

export async function getPrintingSettings() {
  const setting = await prisma.appSetting.findUnique({ where: { key: 'printing' } })
  return readPrintingSettings(setting?.value)
}
