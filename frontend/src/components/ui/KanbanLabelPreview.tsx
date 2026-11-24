import { useEffect, useState } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { createKanbanLabelPng } from '../../lib/kanbanLabelImage'
import { LABEL_PHYSICAL_MM, type LabelMedia, type LabelSize } from '../../lib/kanbanLabelSize'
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
}

interface KanbanLabelPreviewProps {
  data: KanbanLabelData
  labelSize?: LabelSize
  printMode?: PrintMode
}

export function KanbanLabelPreview({ data, labelSize, printMode }: KanbanLabelPreviewProps) {
  const [fetched, setFetched] = useState<{ labelSize: LabelSize; printMode: PrintMode } | null>(null)
  const [qrCanvas, setQrCanvas] = useState<HTMLCanvasElement | null>(null)
  const [png, setPng] = useState('')
  const payloadKey = JSON.stringify(data)
  const effectiveSize = labelSize ?? fetched?.labelSize
  const effectiveMode = printMode ?? fetched?.printMode
  const hasMedia = labelSize !== undefined || fetched !== null
  const media: LabelMedia | null = !hasMedia
    ? null
    : effectiveMode === 'a4_4up' ? 'a4_cell' : (effectiveSize ?? '100x150')
  const physical = media === null ? null : LABEL_PHYSICAL_MM[media]

  useEffect(() => {
    if (labelSize && printMode) return
    let active = true
    void getPrintingSettings()
      .then((value) => {
        if (active) setFetched({ labelSize: value.labelSize, printMode: value.printMode })
      })
      .catch(() => {})
    return () => { active = false }
  }, [labelSize, printMode])

  useEffect(() => {
    if (!qrCanvas || !media) return
    let active = true
    void createKanbanLabelPng(data, qrCanvas, media)
      .then((base64) => { if (active) setPng(`data:image/png;base64,${base64}`) })
      .catch(() => { if (active) setPng('') })
    return () => { active = false }
  }, [payloadKey, qrCanvas, media])

  return (
    <div className="kanban-label-preview">
      <div style={{ display: 'none' }}>
        <QRCodeCanvas ref={setQrCanvas} value={data.payload} size={360} level="M" />
      </div>
      {png && physical && media ? (
        <img
          className="kanban-label-preview__image"
          src={png}
          alt="Kanban label"
          style={{ width: `${physical.width}mm`, height: `${physical.height}mm` }}
        />
      ) : (
        <span className="muted small">Memuat preview label…</span>
      )}
      <span className="muted small">
        {media === 'a4_cell' ? '1 dari 4 label per lembar A4' : '1 label per lembar/potongan'}
      </span>
    </div>
  )
}
