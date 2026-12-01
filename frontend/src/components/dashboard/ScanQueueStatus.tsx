import { Boxes, Factory, ScanLine, Store, Package } from 'lucide-react'
import type { ScanEvent, ScanPendingCounts } from '../../lib/dashboardScanState'
import { StatCard } from '../ui/StatCard'

const destinationLabel: Record<ScanEvent['destination'], string> = {
  assy: 'Assy',
  'sub-assy': 'Sub Assy',
  part: 'Part',
  supplier: 'Supplier',
}

export function ScanQueueStatus({ pending, latest }: { pending: ScanPendingCounts | null; latest: ScanEvent | null }) {
  return (
    <section className="kpi-grid" aria-label="Scan queue status">
      <StatCard
        label="Scan Assy"
        value={pending ? `${pending.assy}` : '—'}
        suffix="pending"
        icon={Factory}
        tone="orange"
        note="Menunggu scan"
      />
      <StatCard
        label="Scan Sub Assy"
        value={pending ? `${pending.subAssy}` : '—'}
        suffix="pending"
        icon={Boxes}
        tone="sky"
        note="Menunggu scan"
      />
      <StatCard
        label="Scan Part"
        value={pending ? `${pending.part}` : '—'}
        suffix="pending"
        icon={Package}
        tone="purple"
        note="Menunggu scan"
      />
      <StatCard
        label="Scan Supplier"
        value={pending ? `${pending.supplier}` : '—'}
        suffix="pending"
        icon={Store}
        tone="green"
        note="Menunggu scan"
      />
      <StatCard
        label="Latest part"
        value={latest?.partNumber ?? '—'}
        icon={ScanLine}
        tone="amber"
        note={latest ? `Tujuan ${destinationLabel[latest.destination]}` : 'Belum ada scan'}
      />
    </section>
  )
}
