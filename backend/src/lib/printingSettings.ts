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

const labelLayoutSchema = z.object({
  qrX: z.number().min(0).max(900),
  qrY: z.number().min(0),
  qrSize: z.number().min(80).max(600),
  fontFamily: z.enum(['sans-serif', 'serif', 'monospace']),
  fontSize: z.number().min(14).max(64),
  letterSpacing: z.number().min(-2).max(12),
  lineSpacing: z.number().min(30).max(140),
})

export type LabelLayout = z.infer<typeof labelLayoutSchema>

export const defaultLabelLayout: LabelLayout = {
  qrX: 640,
  qrY: 60,
  qrSize: 200,
  fontFamily: 'sans-serif',
  fontSize: 28,
  letterSpacing: 0,
  lineSpacing: 74,
}

export const printingSettingsSchema = z.object({
  autoPrint: z.boolean(),
  labelSize: z.enum(ALLOWED_LABEL_SIZES),
  copies: z.number().int().min(1).max(10),
  symbology: z.enum(['code128', 'qr', 'both']),
  dpi: z.enum(['203', '300']),
  printMode: z.enum(['a4_4up', 'thermal_single']).default('a4_4up'),
  labelLayout: labelLayoutSchema.default(() => ({ ...defaultLabelLayout })),
}).superRefine((value, ctx) => {
  // Reference canvas is 900px wide; label height in px is 900 * heightMm / widthMm.
  const [widthMm, heightMm] = value.labelSize.split('x').map(Number)
  const maxY = Math.round(900 * heightMm / widthMm)
  if (value.labelLayout.qrY > maxY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['labelLayout', 'qrY'],
      message: 'qrY exceeds the active label height',
    })
  }
})

export const defaultPrintingSettings = {
  autoPrint: true,
  labelSize: '100x150' as const,
  copies: 1,
  symbology: 'code128' as const,
  dpi: '203' as const,
  printMode: 'a4_4up' as const,
  labelLayout: { ...defaultLabelLayout },
}

export function readPrintingSettings(value: unknown) {
  const parsed = printingSettingsSchema.safeParse(value)
  if (!parsed.success) {
    return { ...defaultPrintingSettings, labelLayout: { ...defaultLabelLayout } }
  }
  // Migrate only the untouched legacy default; any edited layout is kept as saved.
  const layout = parsed.data.labelLayout
  const isLegacyDefault = layout.qrX === 480 && layout.qrY === 390 && layout.qrSize === 380
    && layout.fontFamily === 'sans-serif' && layout.fontSize === 28
    && layout.letterSpacing === 0 && layout.lineSpacing === 74
  return isLegacyDefault
    ? { ...parsed.data, labelLayout: { ...defaultLabelLayout } }
    : parsed.data
}

export async function getPrintingSettings() {
  const setting = await prisma.appSetting.findUnique({ where: { key: 'printing' } })
  return readPrintingSettings(setting?.value)
}
