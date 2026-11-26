export type FontFamily = 'sans-serif' | 'serif' | 'monospace'

export interface LabelLayout {
  qrX: number
  qrY: number
  qrSize: number
  fontFamily: FontFamily
  fontSize: number
  letterSpacing: number
  lineSpacing: number
}

export const DEFAULT_LABEL_LAYOUT: LabelLayout = {
  qrX: 640,
  qrY: 60,
  qrSize: 200,
  fontFamily: 'sans-serif',
  fontSize: 28,
  letterSpacing: 0,
  lineSpacing: 74,
}

const REFERENCE_WIDTH_PX = 900
const BASE_FONT_SIZE = 28

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function clampLabelLayout(layout: LabelLayout, labelHeightPx: number): LabelLayout {
  const qrSize = clamp(layout.qrSize, 80, 600)
  return {
    ...layout,
    qrSize,
    qrX: clamp(layout.qrX, 0, REFERENCE_WIDTH_PX - qrSize),
    qrY: clamp(layout.qrY, 0, labelHeightPx - qrSize),
    fontSize: clamp(layout.fontSize, 14, 64),
    letterSpacing: clamp(layout.letterSpacing, -2, 12),
    lineSpacing: clamp(layout.lineSpacing, 30, 140),
  }
}

export function applyLayoutPatch(
  current: LabelLayout,
  patch: Partial<LabelLayout>,
  labelHeightPx: number,
): LabelLayout {
  return clampLabelLayout({ ...current, ...patch }, labelHeightPx)
}

export interface DragInput {
  clientX: number
  clientY: number
  rectLeft: number
  rectTop: number
  rectWidth: number
  rectHeight: number
  qrSize: number
  labelWidthPx: number
  labelHeightPx: number
}

export function dragToQrPosition(input: DragInput): { qrX: number; qrY: number } {
  const canvasX = (input.clientX - input.rectLeft) * input.labelWidthPx / input.rectWidth
  const canvasY = (input.clientY - input.rectTop) * input.labelHeightPx / input.rectHeight
  return {
    qrX: canvasX - input.qrSize / 2,
    qrY: canvasY - input.qrSize / 2,
  }
}

export function cellRowY(index: number, startY: number, lineSpacing: number): number {
  return startY + Math.floor(index / 2) * lineSpacing
}

export function detailFooterY(startY: number, lineSpacing: number, cellCount: number): number {
  const lastLabelY = cellRowY(cellCount - 1, startY, lineSpacing)
  return lastLabelY + Math.round(lineSpacing * 0.55) + lineSpacing
}

export function fontPx(basePx: number, fontSize: number): number {
  return Math.round(basePx * fontSize / BASE_FONT_SIZE * 100) / 100
}
