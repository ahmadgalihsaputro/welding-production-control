import { Activity, AlertTriangle, Calculator, Calendar, ClipboardList, Clock, Layers, PackageX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { Tabs } from '../../components/ui/Tabs'
import { useAuth } from '../../contexts/AuthContext'
import { describeApiError } from '../../lib/api'
import {
  calculateWeeklyPlan,
  getWeeklyPlan,
  type WeeklyPlanCalculateResponse,
  type WeeklyProductionPlan,
} from '../../lib/weeklyPlanApi'
import { formatNumber, formatDateIndo } from '../../lib/utils'
import type { AllocationStatus, Tone } from '../../types'

const TAB_ITEMS = [
  { value: 'ringkasan', label: 'Ringkasan Kalkulasi' },
  { value: 'harian', label: 'Alokasi Harian' },
  { value: 'part', label: 'Alokasi Part & Shift' },
  { value: 'tersimpan', label: 'Data Tersimpan' },
]

const statusTone: Record<AllocationStatus, Tone> = {
  OK: 'success',
  MASTER_DATA_MISSING: 'warning',
  KANBAN_FORCED_OVERTIME: 'orange',
  OVERLOAD: 'danger',
  NO_ACTIVE_SHIFT: 'neutral',
}

const statusLabel: Record<AllocationStatus, string> = {
  OK: 'OK',
  MASTER_DATA_MISSING: 'Master Data Kurang',
  KANBAN_FORCED_OVERTIME: 'Overtime Paksa Kanban',
  OVERLOAD: 'Overload',
  NO_ACTIVE_SHIFT: 'Tanpa Shift Aktif',
}

function InvariantRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="cell-stack" style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
      <span className={ok ? 'mono' : 'mono strong'} style={{ color: ok ? 'var(--ok, #16a34a)' : 'var(--danger, #dc2626)' }}>
        {ok ? '✓' : '✗'}
      </span>
      <span className="cell-sub">{label}</span>
    </div>
  )
}

export function WeeklyPlanDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'

  const [plan, setPlan] = useState<WeeklyProductionPlan | null>(null)
  const [result, setResult] = useState<WeeklyPlanCalculateResponse | null>(null)
  const [activeTab, setActiveTab] = useState('ringkasan')
  const [loading, setLoading] = useState(true)
  const [calculating, setCalculating] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadPlan = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const data = await getWeeklyPlan(id)
      setPlan(data)
    } catch (loadError) {
      setError(describeApiError(loadError, 'Gagal memuat rencana produksi.'))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadPlan()
  }, [loadPlan])

  const handleCalculate = async () => {
    if (!id || !isAdmin) {
      setError('Hanya Admin yang boleh menjalankan kalkulasi.')
      return
    }
    setCalculating(true)
    setError('')
    setNotice('')
    try {
      const response = await calculateWeeklyPlan(id)
      setResult(response)
      setNotice('Kalkulasi preview selesai. Hasil belum tersimpan ke database.')
    } catch (calcError) {
      setError(describeApiError(calcError, 'Gagal menghitung alokasi produksi.'))
    } finally {
      setCalculating(false)
    }
  }

  const totals = useMemo(() => {
    if (!result) return null
    let demandPcs = 0
    let allocatedPcs = 0
    let backlogPcs = 0
    let s1Pcs = 0
    let s2Pcs = 0
    let overtimeMinutes = 0
    let spareMinutes = 0
    let overloadMinutes = 0
    let invariantPlanned = true
    let invariantDaily = true
    for (const alloc of result.dailyAllocations) {
      const dayDemand = alloc.lines.reduce(
        (sum, line) =>
          sum +
          (result.plan.lines.find((pl) => pl.id === line.lineId)?.days.find((d) => d.collectDate === alloc.collectDate)?.customerCollectQty ?? 0),
        0,
      )
      const dayPlanned = alloc.lines.reduce((sum, line) => sum + line.plannedQtyPcs, 0)
      const dayBacklog = alloc.lines.reduce((sum, line) => sum + line.backlogPcs, 0)
      allocatedPcs += dayPlanned
      backlogPcs += dayBacklog
      overtimeMinutes += alloc.overtimeMinutes
      spareMinutes += alloc.totalSpareMinutes
      overloadMinutes += alloc.overloadMinutes
      if (dayPlanned + dayBacklog !== dayDemand) invariantDaily = false
      for (const line of alloc.lines) {
        s1Pcs += line.s1Pcs
        s2Pcs += line.s2Pcs
        if (line.plannedQtyPcs !== line.s1Pcs + line.s2Pcs) invariantPlanned = false
      }
    }
    for (const line of result.plan.lines) demandPcs += line.customerCollectQty
    return { demandPcs, allocatedPcs, backlogPcs, s1Pcs, s2Pcs, overtimeMinutes, spareMinutes, overloadMinutes, invariantPlanned, invariantDaily }
  }, [result])

  const period = plan
    ? `${formatDateIndo(plan.periodStart)} – ${formatDateIndo(plan.periodEnd)}`
    : ''

  return (
    <div className="page">
      <PageHeader
        eyebrow="Production Control"
        title={plan ? plan.planNumber : 'Detail Rencana Mingguan'}
        subtitle={plan ? `Periode ${period} • Rev ${plan.revision} • ${plan.workingDays} hari kerja` : 'Rencana produksi mingguan'}
        meta={
          plan && (
            <>
              <span className="page-meta__item">
                <Calendar size={12} /> {period}
              </span>
              <span className="page-meta__item">
                {plan.lines.length} part number
              </span>
              <span className="page-meta__item">
                <Badge tone={plan.status === 'draft' ? 'orange' : 'danger'}>
                  {plan.status === 'draft' ? 'Draft' : 'Dibatalkan'}
                </Badge>
              </span>
            </>
          )
        }
        actions={
          isAdmin && plan?.status === 'draft' && (
            <Button
              variant="primary"
              leftIcon={<Calculator size={15} />}
              loading={calculating}
              onClick={() => void handleCalculate()}
            >
              Hitung (Preview)
            </Button>
          )
        }
      />

      {error && <Callout tone="danger" title="Gagal">{error}</Callout>}
      {notice && <Callout tone="info" title="Info">{notice}</Callout>}
      {loading && !plan && <Callout tone="info">Memuat data rencana…</Callout>}

      {result && !result.operationalReady && (
        <Callout tone="warning" title="Stage 4 belum siap operasional">
          Hasil kalkulasi <strong>belum dapat dipakai sebagai rencana produksi resmi</strong>.
          Ada master data atau konfigurasi produksi yang belum lengkap:
          {result.weeklySummary.daysWithMasterDataMissing > 0 && (
            <> {result.weeklySummary.daysWithMasterDataMissing} hari dengan master data kurang.</>
          )}
          {' '}Lengkapi cycle time di menu <a href="/master/cycle-time">Cycle Time &amp; Capacity</a> lalu hitung ulang.
        </Callout>
      )}
      {result && result.operationalReady && (
        <Callout tone="success" title="Master data lengkap">
          Semua hari memiliki master data lengkap. Keputusan bisnis A-02/A-06/A-08 masih
          menunggu, jadi hasil tetap preview dan belum tersimpan.
        </Callout>
      )}
      {result && result.weeklySummary.daysWithOverload > 0 && (
        <Callout tone="danger" title="Overload terdeteksi">
          <AlertTriangle size={13} /> {result.weeklySummary.daysWithOverload} hari melebihi kapasitas
          ({formatNumber(totals?.overloadMinutes ?? 0)} menit kelebihan). Backlog total{' '}
          {formatNumber(totals?.backlogPcs ?? 0)} pcs.
        </Callout>
      )}

      <Tabs items={TAB_ITEMS} value={activeTab} onChange={setActiveTab} ariaLabel="Tab detail rencana" />

      {activeTab === 'ringkasan' && (
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && (
            <Callout tone="info" title="Belum dihitung">
              Klik <strong>Hitung (Preview)</strong> untuk melihat alokasi produksi. Kalkulasi
              preview tidak menulis ke database.
            </Callout>
          )}
          {result && totals && (
            <>
              <div className="stat-grid">
                <StatCard label="Total Demand (pcs)" value={formatNumber(totals.demandPcs)} icon={ClipboardList} tone="orange" />
                <StatCard label="Teralokasi (pcs)" value={formatNumber(totals.allocatedPcs)} icon={Activity} tone="sky" />
                <StatCard label="Backlog (pcs)" value={formatNumber(totals.backlogPcs)} icon={PackageX} tone={totals.backlogPcs > 0 ? 'red' : 'green'} />
                <StatCard label="Shift 1 (pcs)" value={formatNumber(totals.s1Pcs)} icon={Clock} tone="orange" />
                <StatCard label="Shift 2 (pcs)" value={formatNumber(totals.s2Pcs)} icon={Clock} tone="purple" />
                <StatCard label="Overtime (menit)" value={formatNumber(totals.overtimeMinutes)} icon={Clock} tone={totals.overtimeMinutes > 0 ? 'red' : 'green'} />
                <StatCard label="Spare (menit)" value={formatNumber(totals.spareMinutes)} icon={Clock} tone="green" />
                <StatCard label="Overload (menit)" value={formatNumber(totals.overloadMinutes)} icon={AlertTriangle} tone={totals.overloadMinutes > 0 ? 'red' : 'green'} />
              </div>

              <div>
                <h3 style={{ margin: '0 0 8px' }}>Validasi Invarian</h3>
                <InvariantRow
                  ok={totals.invariantPlanned}
                  label="plannedQtyPcs = s1Pcs + s2Pcs untuk semua baris"
                />
                <InvariantRow
                  ok={totals.invariantDaily}
                  label="allocated + backlog = demand untuk semua hari"
                />
              </div>

              <div>
                <h3 style={{ margin: '0 0 8px' }}>Ringkasan Mingguan</h3>
                <div className="cell-stack">
                  <span className="cell-sub">
                    Total menit terpakai: {formatNumber(result.weeklySummary.totalMinutes)} menit
                  </span>
                  <span className="cell-sub">
                    Backlog: {formatNumber(result.weeklySummary.totalBacklogPcs)} pcs ({formatNumber(result.weeklySummary.totalBacklogMinutes)} menit)
                  </span>
                  <span className="cell-sub">
                    Hari overload: {result.weeklySummary.daysWithOverload} • hari master data kurang:{' '}
                    {result.weeklySummary.daysWithMasterDataMissing} • hari overtime paksa kanban:{' '}
                    {result.weeklySummary.daysWithForcedOvertime}
                  </span>
                </div>
              </div>

              <div>
                <h3 style={{ margin: '0 0 8px' }}>Per Line (Agregat Mingguan)</h3>
                <div className="cell-stack">
                  {result.plan.lines.map((line) => {
                    const agg = result.dailyAllocations.reduce(
                      (acc, alloc) => {
                        const l = alloc.lines.find((x) => x.lineId === line.id)
                        if (!l) return acc
                        acc.planned += l.plannedQtyPcs
                        acc.s1 += l.s1Pcs
                        acc.s2 += l.s2Pcs
                        acc.backlog += l.backlogPcs
                        return acc
                      },
                      { planned: 0, s1: 0, s2: 0, backlog: 0 },
                    )
                    return (
                      <div key={line.id} className="cell-stack" style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
                        <span className="cell-main mono strong">{line.partNumber}</span>
                        <Badge tone={line.masterDataStatus === 'OK' ? 'success' : 'warning'}>
                          {line.masterDataStatus === 'OK' ? 'Master data OK' : 'Master data kurang'}
                        </Badge>
                        <span className="cell-sub">
                          demand {formatNumber(line.customerCollectQty)} pcs • planned {formatNumber(agg.planned)} pcs
                          (S1 {formatNumber(agg.s1)} + S2 {formatNumber(agg.s2)}) • backlog {formatNumber(agg.backlog)} pcs
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {activeTab === 'harian' && (
        <section className="card">
          {result ? (
            <Callout tone="info">Tabel alokasi harian akan diimplementasi pada Fase 3.</Callout>
          ) : (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
            </Callout>
          )}
        </section>
      )}

      {activeTab === 'part' && (
        <section className="card">
          {result ? (
            <Callout tone="info">Tabel alokasi part &amp; shift akan diimplementasi pada Fase 4.</Callout>
          ) : (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
            </Callout>
          )}
        </section>
      )}

      {activeTab === 'tersimpan' && (
        <section className="card">
          {plan ? (
            <div className="cell-stack">
              <span className="cell-sub">
                Status: <Badge tone={plan.status === 'draft' ? 'orange' : 'danger'}>
                  {plan.status === 'draft' ? 'Draft' : 'Dibatalkan'}
                </Badge>
              </span>
              {plan.lines.map((line) => (
                <div key={line.id} className="cell-stack">
                  <span className="cell-main mono strong">{line.partNumber}</span>
                  <span className="cell-sub">
                    demand mingguan {formatNumber(line.customerCollectQty)} pcs • kanban {line.kanbanRequired} •
                    cycle time {line.cycleTimeSeconds ?? '—'} detik
                  </span>
                  {line.days.map((day) => (
                    <span key={day.id} className="cell-sub mono">
                      {day.collectDate}: demand {formatNumber(day.customerCollectQty)} pcs • planned kanban {day.plannedKanban}
                    </span>
                  ))}
                </div>
              ))}
              <Callout tone="warning" title="Alokasi produksi belum tersimpan">
                Persist hasil kalkulasi diaktifkan pada Fase 5 setelah keputusan A-02/A-06/A-08 lengkap.
              </Callout>
            </div>
          ) : (
            <Callout tone="info">Memuat data rencana…</Callout>
          )}
        </section>
      )}

      {plan?.status === 'cancelled' && (
        <Callout tone="danger" title="Rencana dibatalkan">
          Rencana ini dibatalkan{plan.cancelReason ? `: ${plan.cancelReason}` : ''}. Kalkulasi tidak tersedia.
          <Layers size={12} /> <Activity size={12} />
        </Callout>
      )}
    </div>
  )
}
