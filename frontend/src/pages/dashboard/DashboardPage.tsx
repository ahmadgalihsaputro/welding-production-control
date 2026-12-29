import { useEffect, useReducer, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ScanQueueStatus } from '../../components/dashboard/ScanQueueStatus'
import { Badge } from '../../components/ui/Badge'
import { Callout } from '../../components/ui/Callout'
import { useAuth } from '../../contexts/AuthContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { describeApiError } from '../../lib/api'
import { getDashboardProductionProgress, type DashboardProductionProgress } from '../../lib/dashboardApi'
import {
  applyScanEvent,
  applyScanSnapshot,
  type DashboardScanState,
  type ScanEvent,
  type ScanPendingCounts,
  type ScanSnapshot,
} from '../../lib/dashboardScanState'
import { getScanPending } from '../../lib/inventoryApi'
import { openScanStream } from '../../lib/scanStream'
import { formatDateIndo, formatNumber } from '../../lib/utils'
import { ProductionProgressChart } from './ProductionProgressChart'
import { StockStoreCharts } from './StockStoreCharts'

type ScanAction =
  | { type: 'snapshot'; snapshot: ScanSnapshot }
  | { type: 'event'; event: ScanEvent }
  | { type: 'pending'; pending: ScanPendingCounts }

function scanReducer(state: DashboardScanState, action: ScanAction): DashboardScanState {
  switch (action.type) {
    case 'snapshot':
      return applyScanSnapshot(state, action.snapshot)
    case 'event':
      return applyScanEvent(state, action.event)
    case 'pending':
      return { ...state, pending: action.pending }
  }
}

const initialScanState: DashboardScanState = { pending: null, latest: null, seenRequestCodes: [] }

export function DashboardPage() {
  const { user, activeLine, activeWorkArea } = useAuth()
  const { t } = usePreferences()
  const [dashboard, setDashboard] = useState<DashboardProductionProgress | null>(null)
  const [error, setError] = useState('')
  const [scanState, dispatchScan] = useReducer(scanReducer, initialScanState)
  const scanStateRef = useRef(scanState)
  const refreshDashboard = useRef<() => void>(() => {})
  scanStateRef.current = scanState

  const dashboardLine = activeWorkArea?.line ?? activeLine
  useEffect(() => {
    let requestId = 0
    const refresh = async () => {
      const current = ++requestId
      try {
        const data = await getDashboardProductionProgress(dashboardLine)
        if (requestId !== current) return
        setDashboard(data)
        setError('')
      } catch (loadError) {
        if (requestId !== current) return
        setError(describeApiError(loadError, t('Data dashboard gagal dimuat.', 'Dashboard data failed to load.')))
      }
    }

    setDashboard(null)
    setError('')
    refreshDashboard.current = () => void refresh()
    void refresh()
    const timer = window.setInterval(refreshDashboard.current, 30_000)
    return () => {
      requestId++
      window.clearInterval(timer)
      refreshDashboard.current = () => {}
    }
  }, [dashboardLine, t])

  useEffect(() => {
    const closeScanStream = openScanStream({
      onFrame(frame) {
        if (frame.name === 'queue' || frame.name === 'ready') {
          refreshDashboard.current()
          return
        }
        if (frame.name === 'snapshot') {
          const snapshot = frame.data as ScanSnapshot
          const next = applyScanSnapshot(scanStateRef.current, snapshot)
          scanStateRef.current = next
          dispatchScan({ type: 'snapshot', snapshot })
          return
        }
        if (frame.name !== 'scan') return
        const event = frame.data as ScanEvent
        const current = scanStateRef.current
        const next = applyScanEvent(current, event)
        if (next === current) return
        scanStateRef.current = next
        dispatchScan({ type: 'event', event })
        void getScanPending()
          .then((pending) => {
            scanStateRef.current = { ...scanStateRef.current, pending }
            dispatchScan({ type: 'pending', pending })
          })
          .catch(() => {})
      },
      onUnauthorized: () => {},
      onError: () => {},
    })
    return closeScanStream
  }, [])

  const data = dashboard?.line === dashboardLine ? dashboard : null
  const firstName = user?.name.split(' ')[0]
  const queueType = activeWorkArea?.type ?? (user?.role === 'operator_sub_assy' ? 'Sub Assy' : 'Assy')
  const queuePath = queueType === 'Assy' ? '/production/assy-queue' : '/production/queue'
  const role = user?.role
  const canOpenQueue = role && ['admin', 'leader', 'management', 'operator_assy', 'operator_sub_assy', 'operator_both'].includes(role)
  const lineLabel = dashboardLine === 'all' ? t('Semua line', 'All lines') : dashboardLine

  return (
    <div className="dashboard">
      <header className="dashboard-heading">
        <div>
          <h1>Dashboard</h1>
          {firstName && <p className="small muted">{t('Halo', 'Hello')}, {firstName}</p>}
        </div>
        {data && (
          <div className="dashboard-heading__meta">
            <time dateTime={data.productionDate}>{formatDateIndo(data.productionDate)}</time>
            <Badge tone="info">{t('Shift aktif', 'Active shift')}: {data.shift}</Badge>
          </div>
        )}
      </header>

      {error && <Callout tone="danger">{error}</Callout>}
      {data ? (
        <>
          <ProductionProgressChart key={`${data.line}/${data.productionDate}`} data={data} lineLabel={lineLabel} />
          <StockStoreCharts key={`stock/${data.line}`} data={data} lineLabel={lineLabel} />
        </>
      ) : !error && (
        <Callout tone="info">{t('Memuat progres produksi…', 'Loading production progress…')}</Callout>
      )}

      <div className="dashboard-operations">
        <ScanQueueStatus pending={scanState.pending} latest={scanState.latest} />
        {data && canOpenQueue && (
          <section className="card dashboard-operations__item">
            <h2 className="section-title">{t('Antrian', 'Queue')} {queueType}</h2>
            <span>{formatNumber(queueType === 'Assy' ? data.queue.assy : data.queue.subAssy)} {t('item belum selesai', 'open items')}</span>
            <Link className="btn btn-ghost btn-sm" to={queuePath}>{t('Buka antrian', 'Open queue')}</Link>
          </section>
        )}
        {data && data.stockAlerts > 0 && (role === 'admin' || role === 'leader') && (
          <section className="card dashboard-operations__item">
            <h2 className="section-title">{t('Peringatan Material', 'Material Alerts')}</h2>
            <span>{formatNumber(data.stockAlerts)} {t('part stok rendah atau kosong', 'parts with low or empty stock')}</span>
            <Link className="btn btn-ghost btn-sm" to="/inventory/overview">{t('Lihat inventory', 'View inventory')}</Link>
          </section>
        )}
      </div>
    </div>
  )
}
