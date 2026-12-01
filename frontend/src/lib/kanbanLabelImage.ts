import askaLogo from '../assets/aska_icon.png'
import type { KanbanLabelData } from '../components/ui/KanbanLabelPreview'
import { cellRowY, clampLabelLayout, DEFAULT_LABEL_LAYOUT, detailFooterY, fontPx, type LabelLayout } from './kanbanLabelLayout'
import { centerOffsetPx, labelImageSize, type LabelMedia } from './kanbanLabelSize'
import type { LabelSize } from './kanbanLabelSize'

const SAFE_TOP_PX = 160
const BOTTOM_SAFE_PX = 40
const CONTENT_BOTTOM_PX = 830

export function createPreviewKanbanId(): string {
  const uuid = globalThis.crypto?.randomUUID
  if (typeof uuid === 'function') return uuid.call(globalThis.crypto)
  return `PREVIEW-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function kanbanQrValue(data: KanbanLabelData): string {
  return data.partNumber
}

function loadLogo(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Logo ASKA gagal dimuat.'))
    image.src = askaLogo
  })
}

function formatPrintTime(value?: string): string {
  if (!value?.trim()) return '--:--'
  const timeOnly = value.match(/^(\d{1,2}):(\d{2})$/)
  if (timeOnly && Number(timeOnly[1]) < 24 && Number(timeOnly[2]) < 60) {
    return `${timeOnly[1].padStart(2, '0')}:${timeOnly[2]}`
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '--:--'
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

export async function createKanbanLabelPng(
  data: KanbanLabelData,
  qrCanvas: HTMLCanvasElement,
  media: LabelMedia = '100x150',
  layout: LabelLayout = DEFAULT_LABEL_LAYOUT,
): Promise<string> {
  const { width: WIDTH, height: HEIGHT } = labelImageSize(media)
  const safeLayout = clampLabelLayout(layout, HEIGHT)
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.')

  const scale = Math.min(1, (HEIGHT - SAFE_TOP_PX - BOTTOM_SAFE_PX) / CONTENT_BOTTOM_PX)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.translate(centerOffsetPx(WIDTH, scale), SAFE_TOP_PX)
  ctx.scale(scale, scale)

  const logo = await loadLogo()
  ctx.drawImage(logo, 48, 48, 150, 75)

  ctx.fillStyle = '#112138'
  ctx.letterSpacing = `${safeLayout.letterSpacing}px`
  ctx.font = `bold ${fontPx(44, safeLayout.fontSize)}px ${safeLayout.fontFamily}`
  ctx.textAlign = 'center'
  ctx.fillText('WPC', 48 + 150 / 2, 160)
  ctx.textAlign = 'left'

  ctx.drawImage(qrCanvas, safeLayout.qrX, safeLayout.qrY, safeLayout.qrSize, safeLayout.qrSize)

  const details: Array<[string, string, number]> = [
    ['OPERATOR', data.operator?.trim() ? data.operator : '—', 60],
    ['SHIFT', data.shift ? `Shift ${data.shift}` : '—', 480],
    ['LINE', data.line || '—', 60],
    ['ITEM', data.partNumber || '—', 480],
    ['QUANTITY', `${data.quantity} pcs`, 60],
    ['STORE LOC', data.storeLocation || '—', 480],
  ]
  details.forEach(([label, value, x], index) => {
    const y = cellRowY(index, 320, safeLayout.lineSpacing)
    ctx.font = `${fontPx(20, safeLayout.fontSize)}px ${safeLayout.fontFamily}`
    ctx.fillStyle = '#687d94'
    ctx.fillText(label, x, y, 360)
    ctx.font = `bold ${fontPx(30, safeLayout.fontSize)}px ${safeLayout.fontFamily}`
    ctx.fillStyle = '#112138'
    ctx.fillText(value, x, y + Math.round(safeLayout.lineSpacing * 0.55), 360)
  })

  ctx.fillStyle = '#52657a'
  ctx.font = `${fontPx(28, safeLayout.fontSize)}px ${safeLayout.fontFamily}`
  ctx.textAlign = 'center'
  ctx.fillText(formatPrintTime(data.printedAt), WIDTH / 2, detailFooterY(320, safeLayout.lineSpacing, details.length))

  return canvas.toDataURL('image/png').split(',')[1]
}

function loadPng(pngBase64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Label PNG gagal dimuat.'))
    image.src = `data:image/png;base64,${pngBase64}`
  })
}

export async function createA4SheetPng(
  data: KanbanLabelData,
  qrCanvas: HTMLCanvasElement,
  labelSize: LabelSize,
  layout: LabelLayout = DEFAULT_LABEL_LAYOUT,
): Promise<string> {
  const labelPng = await createKanbanLabelPng(data, qrCanvas, labelSize, layout)
  const labelImage = await loadPng(labelPng)
  const canvas = document.createElement('canvas')
  canvas.width = 1800
  canvas.height = 2546
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(labelImage, 0, 0, 900, 1273)
  ctx.drawImage(labelImage, 900, 0, 900, 1273)
  ctx.drawImage(labelImage, 0, 1273, 900, 1273)
  ctx.drawImage(labelImage, 900, 1273, 900, 1273)

  return canvas.toDataURL('image/png').split(',')[1]
}
