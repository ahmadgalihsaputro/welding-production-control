import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { createKanbanLabelPng, kanbanQrValue } from '../../lib/kanbanLabelImage'
import { DEFAULT_LABEL_LAYOUT, dragToQrPosition, type LabelLayout } from '../../lib/kanbanLabelLayout'
import { LABEL_PHYSICAL_MM, labelImageSize, type LabelMedia, type LabelSize } from '../../lib/kanbanLabelSize'
import { getPrintingSettings, type PrintMode } from '../../lib/settingsApi'

export interface KanbanLabelData {
  kanbanType: string
  partType: string
  partNumber: string
  model: string
  line: string
  process: string
  quantity: number
  storeLocation: string
  nextProcess: string
  printerName: string
  payload: string
  operator?: string
  shift?: number
  status?: string
  printedAt?: string
}

interface KanbanLabelPreviewProps {
  data: KanbanLabelData
  labelSize?: LabelSize
  printMode?: PrintMode
  layout?: LabelLayout
  onQrDrag?: (x: number, y: number) => void
}

export function KanbanLabelPreview({ data, labelSize, printMode, layout, onQrDrag }: KanbanLabelPreviewProps) {
  const [fetched, setFetched] = useState<{ labelSize: LabelSize; printMode: PrintMode; labelLayout: LabelLayout } | null>(null)
  const [qrCanvas, setQrCanvas] = useState<HTMLCanvasElement | null>(null)
  const [png, setPng] = useState('')
  const draggingRef = useRef(false)
  const payloadKey = JSON.stringify(data)
  const effectiveSize = labelSize ?? fetched?.labelSize
  const effectiveLayout = layout ?? fetched?.labelLayout ?? DEFAULT_LABEL_LAYOUT
  const media: LabelMedia = effectiveSize ?? '100x150'
  const physical = LABEL_PHYSICAL_MM[media]
  let previewOnly = false
  try {
    previewOnly = (JSON.parse(data.payload) as { preview?: boolean } | null)?.preview === true
  } catch {
    previewOnly = false
  }

  useEffect(() => {
    if (labelSize && printMode) return
    let active = true
    void getPrintingSettings()
      .then((value) => {
        if (active) setFetched({ labelSize: value.labelSize, printMode: value.printMode, labelLayout: value.labelLayout })
      })
      .catch(() => {})
    return () => { active = false }
  }, [labelSize, printMode])

  useEffect(() => {
    if (!qrCanvas) return
    let active = true
    void createKanbanLabelPng(data, qrCanvas, media, effectiveLayout)
      .then((base64) => { if (active) setPng(`data:image/png;base64,${base64}`) })
      .catch(() => { if (active) setPng('') })
    return () => { active = false }
  }, [payloadKey, qrCanvas, media, effectiveLayout])

  const qrFromPointerEvent = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const { width: widthPx, height: heightPx } = labelImageSize(media)
    return dragToQrPosition({
      clientX: event.clientX,
      clientY: event.clientY,
      rectLeft: rect.left,
      rectTop: rect.top,
      rectWidth: rect.width,
      rectHeight: rect.height,
      qrSize: effectiveLayout.qrSize,
      labelWidthPx: widthPx,
      labelHeightPx: heightPx,
    })
  }

  const stopQrDrag = () => { draggingRef.current = false }

  const handlePointerDown = (event: PointerEvent<HTMLImageElement>) => {
    if (!onQrDrag) return
    draggingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    const { qrX, qrY } = qrFromPointerEvent(event)
    onQrDrag(qrX, qrY)
  }

  const handlePointerMove = (event: PointerEvent<HTMLImageElement>) => {
    if (!onQrDrag || !draggingRef.current) return
    const { qrX, qrY } = qrFromPointerEvent(event)
    onQrDrag(qrX, qrY)
  }

  const handlePointerUp = () => stopQrDrag()
  const handlePointerCancel = () => stopQrDrag()
  const handleLostPointerCapture = () => stopQrDrag()

  return (
    <div className="kanban-label-preview">
      <div style={{ display: 'none' }}>
        <QRCodeCanvas ref={setQrCanvas} value={kanbanQrValue(data)} size={360} level="M" />
      </div>
      {png ? (
        <img
          className="kanban-label-preview__image"
          src={png}
          alt="Kanban label"
          style={{ width: `${physical.width}mm`, height: `${physical.height}mm` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
        />
      ) : (
        <span className="muted small">Memuat preview label…</span>
      )}
      <span className="muted small">
        Preview satu label ukuran akhir. Cetak uji masih A4 4-up bila mode A4.
      </span>
      {previewOnly ? (
        <span className="muted small">Kartu preview hanya untuk uji cetak dan ditolak saat scan produksi.</span>
      ) : null}
    </div>
  )
}
