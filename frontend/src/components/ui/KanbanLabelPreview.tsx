import { useEffect, useState } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { createKanbanLabelPng } from '../../lib/kanbanLabelImage'
import { type LabelSize } from '../../lib/kanbanLabelSize'
import { getPrintingSettings } from '../../lib/settingsApi'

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
}

export function KanbanLabelPreview({ data, labelSize }: KanbanLabelPreviewProps) {
  const [fetchedSize, setFetchedSize] = useState<LabelSize | null>(null)
  const [qrCanvas, setQrCanvas] = useState<HTMLCanvasElement | null>(null)
  const [png, setPng] = useState('')
  const payloadKey = JSON.stringify(data)
  const effectiveSize = labelSize ?? fetchedSize

  useEffect(() => {
    if (labelSize) return
    let active = true
    void getPrintingSettings()
      .then((value) => { if (active) setFetchedSize(value.labelSize) })
      .catch(() => {})
    return () => { active = false }
  }, [labelSize])

  useEffect(() => {
    if (!qrCanvas || !effectiveSize) return
    let active = true
    void createKanbanLabelPng(data, qrCanvas, effectiveSize)
      .then((base64) => { if (active) setPng(`data:image/png;base64,${base64}`) })
      .catch(() => { if (active) setPng('') })
    return () => { active = false }
  }, [payloadKey, qrCanvas, effectiveSize])

  return (
    <div className="kanban-label-preview">
      <div style={{ display: 'none' }}>
        <QRCodeCanvas ref={setQrCanvas} value={data.payload} size={360} level="M" />
      </div>
      {png ? (
        <img className="kanban-label-preview__image" src={png} alt="Kanban label" />
      ) : (
        <span className="muted small">Memuat preview label…</span>
      )}
    </div>
  )
}
