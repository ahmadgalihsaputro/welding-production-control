import { z } from 'zod'
import { prisma } from './prisma.js'

export type LabelSize = '100x150' | '80x100' | '60x80'
export type PrintMode = 'a4_4up' | 'thermal_single'

export const printingSettingsSchema = z.object({
  autoPrint: z.boolean(),
  labelSize: z.enum(['100x150', '80x100', '60x80']),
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
