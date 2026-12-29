import { ScanLine } from 'lucide-react'
import type { ScanEvent, ScanPendingCounts } from '../../lib/dashboardScanState'
import { usePreferences } from '../../contexts/PreferencesContext'

const destinationLabel: Record<ScanEvent['destination'], string> = {
  assy: 'Assy',
  'sub-assy': 'Sub Assy',
  part: 'Part',
  supplier: 'Supplier',
}

export function ScanQueueStatus({ pending, latest }: { pending: ScanPendingCounts | null; latest: ScanEvent | null }) {
  const { t } = usePreferences()
  const counts = [
    { name: 'Assy', count: pending?.assy },
    { name: 'Sub Assy', count: pending?.subAssy },
    { name: 'Part', count: pending?.part },
    { name: 'Supplier', count: pending?.supplier },
  ]

  return (
    <section className="card dashboard-operations__item dashboard-operations__item--scan">
      <h2 className="section-title section-title--icon">
        <ScanLine size={18} aria-hidden="true" />
        {t('Menunggu Scan', 'Pending Scans')}
      </h2>
      <ul className="dashboard-scan-counts">
        {counts.map(({ name, count }) => (
          <li key={name}><span>{name}</span><strong>{count ?? '—'}</strong></li>
        ))}
      </ul>
      <p className="small muted">
        {latest ? (
          <>{t('Scan terakhir', 'Latest scan')}: <strong>{latest.partNumber}</strong> · {destinationLabel[latest.destination]}</>
        ) : t('Belum ada scan', 'No scans yet')}
      </p>
    </section>
  )
}
