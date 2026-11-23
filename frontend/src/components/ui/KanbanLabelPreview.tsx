import { Badge } from './Badge'
import { QRCodeSVG } from 'qrcode.react'
import askaLogo from '../../assets/aska_icon.png'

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
  const details = [
    { label: 'Qty', value: `${data.quantity} pcs` },
    { label: 'Operator', value: data.operator?.trim() ? data.operator : data.line },
    { label: 'Shift', value: data.shift ? `Shift ${data.shift}` : '—' },
    { label: 'Store Location', value: data.storeLocation },
    { label: 'Jenis', value: data.partType.replace(/_/g, ' ') },
    { label: 'Process', value: data.process },
    { label: 'Next Process', value: data.nextProcess },
    { label: 'Printer', value: data.printerName },
    { label: 'Status', value: data.status?.trim() ? data.status : '—' },
  ]

  return (
    <div className="kanban-label-preview">
      <div className="kanban-label-preview__head">
        <div className="kanban-label-preview__head-main">
          <strong>WPC · KANBAN</strong>
          <Badge tone={data.kanbanType === 'KD' ? 'orange' : 'neutral'}>{data.kanbanType}</Badge>
        </div>
        <img className="kanban-label-preview__logo" src={askaLogo} alt="ASKA" />
      </div>
      <h3 className="kanban-label-preview__pn">{data.partNumber}</h3>
      <p className="kanban-label-preview__model">{data.model} · {data.line} / {data.process}</p>
      <div className="kanban-label-preview__details">
        {details.map((detail) => (
          <div key={detail.label}>
            <span>{detail.label}</span>
            <strong>{detail.value}</strong>
          </div>
        ))}
      </div>
      <div className="kanban-label-preview__qr">
        <QRCodeSVG value={data.payload} size={132} level="M" />
        <small>Operator dan shift diisi saat cetak</small>
      </div>
    </div>
  )
}
