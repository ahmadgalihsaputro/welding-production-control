import type { ScanEvent, ScanPendingCounts } from '../../lib/dashboardScanState'

export function ScanQueueStatus({ pending, latest }: { pending: ScanPendingCounts | null; latest: ScanEvent | null }) {
  return (
    <section className="card scan-queue-status" aria-label="Scan queue status">
      <h2 className="section-title">Scan queue</h2>
      <dl className="scan-queue-status__counts">
        <div>
          <dt>Assy</dt>
          <dd>{pending?.assy ?? '—'}</dd>
        </div>
        <div>
          <dt>Sub Assy</dt>
          <dd>{pending?.subAssy ?? '—'}</dd>
        </div>
        <div>
          <dt>Supplier</dt>
          <dd>{pending?.supplier ?? '—'}</dd>
        </div>
      </dl>
      <p className="scan-queue-status__latest">Latest part: {latest?.partNumber ?? '—'}</p>
    </section>
  )
}
