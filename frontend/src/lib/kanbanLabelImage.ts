import askaLogo from '../assets/aska_icon.png'
import type { KanbanLabelData } from '../components/ui/KanbanLabelPreview'
import { DEFAULT_LABEL_LAYOUT, fontPx, type LabelLayout } from './kanbanLabelLayout'
import { centerOffsetPx, labelImageSize, type LabelMedia } from './kanbanLabelSize'
import type { LabelSize } from './kanbanLabelSize'

const SAFE_TOP_PX = 160
const BOTTOM_SAFE_PX = 40
const CONTENT_BOTTOM_PX = 830

function loadLogo(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Logo ASKA gagal dimuat.'))
    image.src = askaLogo
  })
}

export async function createKanbanLabelPng(
  data: KanbanLabelData,
  qrCanvas: HTMLCanvasElement,
  media: LabelMedia = '100x150',
  layout: LabelLayout = DEFAULT_LABEL_LAYOUT,
): Promise<string> {
  const { width: WIDTH, height: HEIGHT } = labelImageSize(media)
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
  ctx.drawImage(logo, WIDTH - 190, 32, 150, 75)

  ctx.fillStyle = '#112138'
  ctx.letterSpacing = `${layout.letterSpacing}px`
  ctx.font = `bold ${fontPx(40, layout.fontSize)}px ${layout.fontFamily}`
  ctx.fillText('WPC · KANBAN', 40, 72)
  ctx.font = `${fontPx(26, layout.fontSize)}px ${layout.fontFamily}`
  ctx.fillText(`${data.kanbanType} · ${data.partType}`, 40, 112)

  ctx.font = `bold ${fontPx(54, layout.fontSize)}px ${layout.fontFamily}`
  ctx.fillText(data.partNumber, 40, 230, 800)
  ctx.font = `${fontPx(30, layout.fontSize)}px ${layout.fontFamily}`
  ctx.fillText(`${data.model} · ${data.line} / ${data.process}`, 40, 282, 800)

  const details: Array<[string, string]> = [
    ['Qty', `${data.quantity} pcs`],
    ['Operator', data.operator?.trim() ? data.operator : data.line],
    ['Shift', data.shift ? `Shift ${data.shift}` : '—'],
    ['Store Location', data.storeLocation],
    ['Next Process', data.nextProcess],
    ['Printer', data.printerName],
    ['Status', data.status?.trim() ? data.status : '—'],
  ]
  let y = 380
  for (const [label, value] of details) {
    ctx.font = `${fontPx(24, layout.fontSize)}px ${layout.fontFamily}`
    ctx.fillStyle = '#687d94'
    ctx.fillText(label, 40, y, 180)
    ctx.fillStyle = '#112138'
    ctx.font = `bold ${fontPx(28, layout.fontSize)}px ${layout.fontFamily}`
    ctx.fillText(value, 250, y, 190)
    y += layout.lineSpacing
  }

  ctx.drawImage(qrCanvas, layout.qrX, layout.qrY, layout.qrSize, layout.qrSize)
  ctx.fillStyle = '#52657a'
  ctx.font = `${fontPx(22, layout.fontSize)}px ${layout.fontFamily}`
  ctx.fillText('Scan untuk membaca payload Kanban', 480, 810, 380)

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
