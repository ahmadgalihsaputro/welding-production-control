import { useEffect, useState } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { createKanbanLabelPng } from '../../lib/kanbanLabelImage'
import { getPrintingSettings, type PrintingSettings } from '../../lib/settingsApi'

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
}

export function KanbanLabelPreview({ data }: KanbanLabelPreviewProps) {
  const [settings, setSettings] = useState<PrintingSettings | null>(null)
  const [qrCanvas, setQrCanvas] = useState<HTMLCanvasElement | null>(null)
  const [png, setPng] = useState('')
  const payloadKey = JSON.stringify(data)

  useEffect(() => {
    let active = true
    void getPrintingSettings()
      .then((value) => { if (active) setSettings(value) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!qrCanvas || !settings) return
    let active = true
    void createKanbanLabelPng(data, qrCanvas, settings.labelSize)
      .then((base64) => { if (active) setPng(`data:image/png;base64,${base64}`) })
      .catch(() => { if (active) setPng('') })
    return () => { active = false }
  }, [payloadKey, qrCanvas, settings])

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
