import { Activity, AlertTriangle, Calculator, Calendar, ClipboardList, Clock, Layers, PackageX, RefreshCw, Save, CheckCircle, PlayCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { Tabs } from '../../components/ui/Tabs'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { describeApiError } from '../../lib/api'
import { dailyGroupTotals, planDayDemand } from '../../lib/dailyAllocationView'
import { backlogRows, partShiftTotals, shiftRows } from '../../lib/partShiftView'
import { savedDayRows, savedPlanTotals } from '../../lib/savedPlanView'
import {
  getOverloadInfo,
  getReleaseInfo,
  getApprovalReleaseDisabledReasons,
  hasOverload,
} from '../../lib/approvalReleaseView'
import {
  calculateWeeklyPlan,
  describePersistError,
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
  { value: 'persetujuan', label: 'Persetujuan Overload' },
  { value: 'rilis', label: 'Rilis Produksi' },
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

// Activation gate for persistence. Stage 4 is NO-GO operasional: persist stays
// closed until the production migration is applied and decisions A-02/A-06/A-08
// are made. Never derived from operationalReady or cycle time completeness.
const STAGE4_PERSIST_ACTIVATED = false

const PERSIST_LOCKED_REASON =
  'Stage 4 belum diaktifkan untuk penyimpanan operasional (migrasi produksi dan keputusan A-02/A-06/A-08 masih pending).'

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
  const { confirm } = useConfirmation()
  const isAdmin = user?.role === 'admin'

  const [plan, setPlan] = useState<WeeklyProductionPlan | null>(null)
  const [result, setResult] = useState<WeeklyPlanCalculateResponse | null>(null)
  const [activeTab, setActiveTab] = useState('ringkasan')
  const [loading, setLoading] = useState(true)
  const [calculating, setCalculating] = useState(false)
  const [persisting, setPersisting] = useState(false)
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

  // Persistence is prepared but locked: the gate above never opens while
  // Stage 4 is non-operational, so the production app sends no persist request.
  const handlePersist = async (overwrite: boolean) => {
    if (!id || !isAdmin) {
      setError('Hanya Admin yang boleh menyimpan alokasi.')
      return
    }
    if (!STAGE4_PERSIST_ACTIVATED) return
    if (overwrite) {
      const confirmed = await confirm({
        title: 'Konfirmasi timpa alokasi',
        message: 'Hitung ulang dan timpa alokasi yang sudah tersimpan untuk rencana ini?',
        confirmLabel: 'Timpa alokasi',
      })
      if (!confirmed) return
    }
    setPersisting(true)
    setError('')
    setNotice('')
    try {
      await calculateWeeklyPlan(id, { persist: true, persistOverwrite: overwrite })
      setNotice('Alokasi produksi tersimpan di database.')
      await loadPlan()
    } catch (persistError) {
      // 409 keeps the preview result untouched so the user can decide to overwrite.
      setError(describePersistError(persistError))
    } finally {
      setPersisting(false)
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
        (sum, line) => sum + planDayDemand(result.plan.lines, line.lineId, alloc.collectDate),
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
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && !calculating && (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
            </Callout>
          )}
          {calculating && !result && (
            <Callout tone="info" title="Menghitung alokasi harian">
              Kalkulasi preview sedang berjalan. Hasil belum tersimpan ke database.
            </Callout>
          )}
          {result && result.dailyAllocations.length === 0 && (
            <Callout tone="info" title="Tidak ada alokasi harian">
              Tidak ada hari kerja pada periode rencana ini.
            </Callout>
          )}
          {result && result.dailyAllocations.length > 0 && totals && (
            <>
              <div className="stat-grid">
                <StatCard label="Total Demand (pcs)" value={formatNumber(totals.demandPcs)} icon={ClipboardList} tone="orange" />
                <StatCard label="Teralokasi (pcs)" value={formatNumber(totals.allocatedPcs)} icon={Activity} tone="sky" />
                <StatCard label="Backlog (pcs)" value={formatNumber(totals.backlogPcs)} icon={PackageX} tone={totals.backlogPcs > 0 ? 'red' : 'green'} />
                <StatCard label="Overload (menit)" value={formatNumber(totals.overloadMinutes)} icon={AlertTriangle} tone={totals.overloadMinutes > 0 ? 'red' : 'green'} />
                <StatCard label="Spare (menit)" value={formatNumber(totals.spareMinutes)} icon={Clock} tone="green" />
              </div>

              <span className="cell-sub">
                Backlog adalah pcs yang tidak teralokasi. Spare adalah sisa kapasitas menit.
                Baris line tanpa alokasi tetap tampil dengan nilai 0.
              </span>

              {result.dailyAllocations.map((alloc) => {
                const group = dailyGroupTotals(alloc, result.plan.lines)
                return (
                  <div key={`${alloc.productionDate}-${alloc.collectDate}`} style={{ display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                      <Badge tone={statusTone[alloc.allocationStatus]}>{statusLabel[alloc.allocationStatus]}</Badge>
                      <span className="cell-main">Tanggal produksi: {formatDateIndo(alloc.productionDate)}</span>
                      <span className="cell-sub">Tanggal collect: {formatDateIndo(alloc.collectDate)}</span>
                      <span className="cell-sub">Target shift: {alloc.targetShift ?? '—'}</span>
                    </div>

                    <div className="cell-sub" style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                      <span>Normal (menit) <strong>{formatNumber(alloc.normalMinutes)}</strong></span>
                      <span>Overtime (menit) <strong>{formatNumber(alloc.overtimeMinutes)}</strong></span>
                      <span>Spare normal (menit) <strong>{formatNumber(alloc.normalSpareMinutes)}</strong></span>
                      <span>Spare overtime (menit) <strong>{formatNumber(alloc.overtimeSpareMinutes)}</strong></span>
                      <span>Total spare (menit) <strong>{formatNumber(alloc.totalSpareMinutes)}</strong></span>
                      <span>Overload (menit) <strong>{formatNumber(alloc.overloadMinutes)}</strong></span>
                      <span>Total menit hari <strong>{formatNumber(alloc.totalMinutes)}</strong></span>
                    </div>

                    <div className="cell-stack">
                      <InvariantRow ok={group.invariantPlanned} label="plannedQtyPcs = S1 + S2 untuk semua baris hari ini" />
                      <InvariantRow ok={group.invariantDaily} label="allocated + backlog = demand untuk hari ini" />
                    </div>

                    <div className="table-wrap">
                      <table className="data-table table-compact">
                        <thead>
                          <tr>
                            <th>Part number</th>
                            <th className="num">Demand harian (pcs)</th>
                            <th className="num">Planned (pcs)</th>
                            <th className="num">Shift 1 (pcs)</th>
                            <th className="num">Shift 2 (pcs)</th>
                            <th className="num">Backlog (pcs)</th>
                            <th className="num">Total menit line</th>
                          </tr>
                        </thead>
                        <tbody>
                          {alloc.lines.map((line) => (
                            <tr key={line.lineId}>
                              <td>
                                <span className="cell-main mono strong">{line.partNumber}</span>
                                <span className="cell-sub mono">Cycle time {line.cycleTimeSeconds ?? '—'} detik</span>
                              </td>
                              <td className="num">{formatNumber(planDayDemand(result.plan.lines, line.lineId, alloc.collectDate))}</td>
                              <td className="num">{formatNumber(line.plannedQtyPcs)}</td>
                              <td className="num">{formatNumber(line.s1Pcs)}</td>
                              <td className="num">{formatNumber(line.s2Pcs)}</td>
                              <td className="num">{formatNumber(line.backlogPcs)}</td>
                              <td className="num">{formatNumber(line.totalMinutes)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td><strong>Total hari</strong></td>
                            <td className="num"><strong>{formatNumber(group.demandPcs)}</strong></td>
                            <td className="num"><strong>{formatNumber(group.plannedPcs)}</strong></td>
                            <td className="num"><strong>{formatNumber(group.s1Pcs)}</strong></td>
                            <td className="num"><strong>{formatNumber(group.s2Pcs)}</strong></td>
                            <td className="num"><strong>{formatNumber(group.backlogPcs)}</strong></td>
                            <td className="num"><strong>{formatNumber(alloc.totalMinutes)}</strong></td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {alloc.warnings.length > 0 && (
                      <Callout tone="warning" title="Peringatan hari">
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          {alloc.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                        </ul>
                      </Callout>
                    )}
                    {alloc.masterDataIssues.length > 0 && (
                      <Callout tone="warning" title="Master data kurang">
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          {alloc.masterDataIssues.map((issue) => <li key={issue}>{issue}</li>)}
                        </ul>
                      </Callout>
                    )}
                  </div>
                )
              })}
            </>
          )}
        </section>
      )}

      {activeTab === 'part' && (
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && !calculating && (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
            </Callout>
          )}
          {calculating && !result && (
            <Callout tone="info" title="Menghitung alokasi part & shift">
              Kalkulasi preview sedang berjalan. Hasil belum tersimpan ke database.
            </Callout>
          )}
          {result && result.dailyAllocations.length === 0 && (
            <Callout tone="info" title="Tidak ada alokasi part & shift">
              Tidak ada hari kerja pada periode rencana ini.
            </Callout>
          )}
          {result && result.dailyAllocations.length > 0 && (() => {
            const totalsPerShift = partShiftTotals(result.dailyAllocations)
            const hasRows = result.dailyAllocations.some(
              (alloc) =>
                shiftRows(alloc, result.plan.lines).length > 0 ||
                backlogRows(alloc, result.plan.lines).length > 0,
            )
            if (!hasRows) {
              return (
                <Callout tone="info" title="Tidak ada alokasi part & shift">
                  Tidak ada unit yang teralokasi pada periode rencana ini.
                </Callout>
              )
            }
            return (
              <>
                <div className="stat-grid">
                  <StatCard label="Shift 1 (pcs)" value={formatNumber(totalsPerShift.s1Pcs)} icon={Clock} tone="orange" />
                  <StatCard label="Shift 2 (pcs)" value={formatNumber(totalsPerShift.s2Pcs)} icon={Clock} tone="purple" />
                  <StatCard label="Backlog (pcs)" value={formatNumber(totalsPerShift.backlogPcs)} icon={PackageX} tone={totalsPerShift.backlogPcs > 0 ? 'red' : 'green'} />
                </div>

                <span className="cell-sub">
                  <strong>Parsial</strong> = satu kanban berisi pcs lebih sedikit. Kanban tetap satu unit
                  dan tidak dipecah antarshift (A-04).
                  {totalsPerShift.partialUnits > 0 && <> Total unit parsial: {totalsPerShift.partialUnits}.</>}
                </span>

                {result.dailyAllocations.map((alloc) => {
                  const rows = shiftRows(alloc, result.plan.lines)
                  const backlog = backlogRows(alloc, result.plan.lines)
                  const dayS1 = rows.filter((row) => row.shift === 1).reduce((sum, row) => sum + row.pcs, 0)
                  const dayS2 = rows.filter((row) => row.shift === 2).reduce((sum, row) => sum + row.pcs, 0)
                  const dayBacklog = backlog.reduce((sum, row) => sum + row.pcs, 0)
                  return (
                    <div key={`${alloc.productionDate}-${alloc.collectDate}-part`} style={{ display: 'grid', gap: 8 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                        <Badge tone={statusTone[alloc.allocationStatus]}>{statusLabel[alloc.allocationStatus]}</Badge>
                        <span className="cell-main">Tanggal produksi: {formatDateIndo(alloc.productionDate)}</span>
                        <span className="cell-sub">Tanggal collect: {formatDateIndo(alloc.collectDate)}</span>
                        <span className="cell-sub">Target shift: {alloc.targetShift ?? '—'}</span>
                        <span className="cell-sub">
                          S1 {formatNumber(dayS1)} pcs • S2 {formatNumber(dayS2)} pcs • backlog {formatNumber(dayBacklog)} pcs
                        </span>
                      </div>

                      {rows.length > 0 && (
                        <div className="table-wrap">
                          <table className="data-table table-compact">
                            <thead>
                              <tr>
                                <th>Part number</th>
                                <th>Shift</th>
                                <th className="num">Pcs</th>
                                <th className="num">Kanban</th>
                                <th className="num">Total menit</th>
                                <th className="num">Normal (menit)</th>
                                <th className="num">Overtime (menit)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((row) => (
                                <tr key={row.key}>
                                  <td>
                                    <span className="cell-main mono strong">{row.partNumber}</span>
                                    <span className="cell-sub mono">Line {row.lineName ?? '—'}</span>
                                    {row.masterDataStatus && row.masterDataStatus !== 'OK' && (
                                      <Badge tone="warning">Master data kurang</Badge>
                                    )}
                                  </td>
                                  <td>
                                    <Badge tone={row.shift === 1 ? 'orange' : 'sky'}>Shift {row.shift}</Badge>
                                  </td>
                                  <td className="num">{formatNumber(row.pcs)}</td>
                                  <td className="num">
                                    {formatNumber(row.unitCount)}
                                    {row.partialCount > 0 && (
                                      <span className="cell-sub">{formatNumber(row.partialCount)} parsial</span>
                                    )}
                                  </td>
                                  <td className="num">{formatNumber(row.totalMinutes)}</td>
                                  <td className="num">{formatNumber(row.normalMinutes)}</td>
                                  <td className="num">{formatNumber(row.overtimeMinutes)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {backlog.length > 0 && (
                        <div style={{ display: 'grid', gap: 6 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <Badge tone="danger">Backlog</Badge>
                            <span className="cell-sub">Backlog (tidak dialokasikan) — bukan alokasi produksi.</span>
                          </div>
                          <div className="table-wrap">
                            <table className="data-table table-compact">
                              <thead>
                                <tr>
                                  <th>Part number</th>
                                  <th className="num">Pcs</th>
                                  <th className="num">Kanban</th>
                                  <th className="num">Total menit</th>
                                </tr>
                              </thead>
                              <tbody>
                                {backlog.map((row) => (
                                  <tr key={row.key}>
                                    <td>
                                      <span className="cell-main mono strong">{row.partNumber}</span>
                                      <span className="cell-sub mono">Line {row.lineName ?? '—'}</span>
                                    </td>
                                    <td className="num">{formatNumber(row.pcs)}</td>
                                    <td className="num">
                                      {formatNumber(row.unitCount)}
                                      {row.partialCount > 0 && (
                                        <span className="cell-sub">{formatNumber(row.partialCount)} parsial</span>
                                      )}
                                    </td>
                                    <td className="num">{formatNumber(row.totalMinutes)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {alloc.warnings.length > 0 && (
                        <Callout tone="warning" title="Peringatan hari">
                          <ul style={{ margin: 0, paddingLeft: 18 }}>
                            {alloc.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                          </ul>
                        </Callout>
                      )}
                    </div>
                  )
                })}
              </>
            )
          })()}
        </section>
      )}

      {activeTab === 'tersimpan' && (() => {
        const savedRows = plan ? savedDayRows(plan.lines) : []
        const savedTotals = savedPlanTotals(savedRows)
        const persistDisabled = !STAGE4_PERSIST_ACTIVATED || !result || !isAdmin
        return (
          <section className="card" style={{ display: 'grid', gap: 16 }}>
            {loading && !plan && <Callout tone="info">Memuat data rencana…</Callout>}
            {plan && (
              <>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <Badge tone={plan.status === 'draft' ? 'orange' : 'danger'}>
                    {plan.status === 'draft' ? 'Draft' : 'Dibatalkan'}
                  </Badge>
                  <span className="cell-sub">Revisi {plan.revision}</span>
                  {plan.hasOverload && <Badge tone="warning">Ada overload tersimpan</Badge>}
                  <Badge tone={savedRows.length > 0 ? 'success' : 'neutral'}>
                    {savedRows.length > 0 ? 'Alokasi tersimpan' : 'Belum ada alokasi tersimpan'}
                  </Badge>
                </div>

                {result && (
                  <Callout tone="info" title="Hasil kalkulasi adalah preview">
                    Angka pada tab Ringkasan, Alokasi Harian, dan Alokasi Part &amp; Shift adalah
                    preview dan belum tersimpan ke database. Tabel di bawah hanya berisi data yang
                    benar-benar tersimpan di database.
                  </Callout>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <Button
                    variant="primary"
                    leftIcon={<Save size={15} />}
                    loading={persisting}
                    disabled={persistDisabled}
                    title={persistDisabled ? PERSIST_LOCKED_REASON : undefined}
                    onClick={() => void handlePersist(false)}
                  >
                    Simpan hasil kalkulasi
                  </Button>
                  <Button
                    variant="secondary"
                    leftIcon={<RefreshCw size={15} />}
                    loading={persisting}
                    disabled={persistDisabled}
                    title={
                      persistDisabled
                        ? PERSIST_LOCKED_REASON
                        : savedRows.length === 0
                          ? 'Belum ada alokasi tersimpan untuk ditimpa.'
                          : undefined
                    }
                    onClick={() => void handlePersist(true)}
                  >
                    Timpa hasil tersimpan
                  </Button>
                  {persistDisabled && (
                    <span className="cell-sub">{PERSIST_LOCKED_REASON}</span>
                  )}
                </div>

                {savedRows.length === 0 ? (
                  <Callout tone="info" title="Belum ada data tersimpan">
                    Alokasi produksi untuk rencana ini belum pernah disimpan ke database.
                  </Callout>
                ) : (
                  <>
                    <div className="stat-grid">
                      <StatCard label="Hari tersimpan" value={formatNumber(savedTotals.savedDayCount)} icon={Calendar} tone="orange" />
                      <StatCard label="Planned tersimpan (pcs)" value={formatNumber(savedTotals.plannedPcs)} icon={Activity} tone="sky" />
                      <StatCard label="Backlog tersimpan (pcs)" value={formatNumber(savedTotals.backlogPcs)} icon={PackageX} tone={savedTotals.backlogPcs > 0 ? 'red' : 'green'} />
                      <StatCard label="Overload tersimpan (menit)" value={formatNumber(savedTotals.overloadMinutes)} icon={AlertTriangle} tone={savedTotals.overloadMinutes > 0 ? 'red' : 'green'} />
                    </div>

                    <span className="cell-sub">
                      S1 dan S2 tampil sebagai total menit per shift sesuai data yang disimpan
                      backend. Backlog tetap ditampilkan terpisah dari planned.
                    </span>

                    <div className="table-wrap">
                      <table className="data-table table-compact">
                        <thead>
                          <tr>
                            <th>Part number</th>
                            <th>Tanggal produksi</th>
                            <th>Tanggal collect</th>
                            <th className="num">Planned (pcs)</th>
                            <th className="num">S1 (menit)</th>
                            <th className="num">S2 (menit)</th>
                            <th className="num">Backlog (pcs)</th>
                            <th>Status</th>
                            <th>Waktu simpan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {savedRows.map((row) => (
                            <tr key={row.key}>
                              <td>
                                <span className="cell-main mono strong">{row.partNumber}</span>
                                <span className="cell-sub mono">Line {row.lineName}</span>
                              </td>
                              <td>{row.productionDate ? formatDateIndo(row.productionDate) : '—'}</td>
                              <td>{formatDateIndo(row.collectDate)}</td>
                              <td className="num">{formatNumber(row.plannedQtyPcs ?? 0)}</td>
                              <td className="num">{row.s1TotalMinutes === null ? '—' : formatNumber(row.s1TotalMinutes)}</td>
                              <td className="num">{row.s2TotalMinutes === null ? '—' : formatNumber(row.s2TotalMinutes)}</td>
                              <td className="num">{formatNumber(row.backlogPcs ?? 0)}</td>
                              <td>
                                <Badge tone={statusTone[row.allocationStatus as AllocationStatus] ?? 'neutral'}>
                                  {statusLabel[row.allocationStatus as AllocationStatus] ?? row.allocationStatus}
                                </Badge>
                                {row.targetShift !== null && (
                                  <span className="cell-sub">Target shift {row.targetShift}</span>
                                )}
                              </td>
                              <td className="cell-sub mono">{row.updatedAt.replace('T', ' ').slice(0, 16)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        )
      })()}

      {activeTab === 'persetujuan' && (
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
            </Callout>
          )}
          {result && !result.operationalReady && (
            <Callout tone="warning" title="Stage 4 belum siap operasional">
              Hasil kalkulasi belum dapat disetujui karena master data atau konfigurasi belum lengkap.
            </Callout>
          )}
          {result && result.operationalReady && (
            <Callout tone="info" title="Master data lengkap">
              Semua hari memiliki master data lengkap. Keputusan bisnis A-02/A-06/A-08 masih menunggu,
              jadi persetujuan belum dapat diterapkan.
            </Callout>
          )}
          {hasOverload(result) && result && (
            <Callout tone="warning" title="Overload terdeteksi">
              <AlertTriangle size={13} /> {result.weeklySummary.daysWithOverload} hari melebihi kapasitas.
              Total backlog: {formatNumber(result.weeklySummary.totalBacklogPcs)} pcs.
            </Callout>
          )}
          {!hasOverload(result) && result && (
            <Callout tone="info" title="Tidak ada overload">
              Semua hari berada dalam kapasitas. Tidak diperlukan persetujuan overload.
            </Callout>
          )}
          <h3 style={{ margin: '0 0 8px' }}>Status Overload</h3>
          {result && (
            <div className="stat-grid">
              <StatCard
                label="Hari Overload"
                value={formatNumber(result.weeklySummary.daysWithOverload)}
                icon={AlertTriangle}
                tone={result.weeklySummary.daysWithOverload > 0 ? 'red' : 'green'}
              />
              <StatCard
                label="Total Backlog (pcs)"
                value={formatNumber(result.weeklySummary.totalBacklogPcs)}
                icon={PackageX}
                tone={result.weeklySummary.totalBacklogPcs > 0 ? 'red' : 'green'}
              />
              <StatCard
                label="Overload (menit)"
                value={formatNumber(getOverloadInfo(result).totalOverloadMinutes)}
                icon={Clock}
                tone={getOverloadInfo(result).totalOverloadMinutes > 0 ? 'red' : 'green'}
              />
            </div>
          )}
          {hasOverload(result) && result && (
            <div>
              <h4 style={{ margin: '0 0 8px' }}>Detail Overload per Hari</h4>
              <table className="data-table table-compact">
                <thead>
                  <tr>
                    <th>Tanggal Produksi</th>
                    <th className="num">Planned (pcs)</th>
                    <th className="num">Backlog (pcs)</th>
                    <th className="num">Overload (menit)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {getOverloadInfo(result).allocationDetails.map((detail, key) => (
                    <tr key={key}>
                      <td>{detail.productionDate ? formatDateIndo(detail.productionDate) : '—'}</td>
                      <td className="num">{formatNumber(detail.plannedQtyPcs)}</td>
                      <td className="num">{formatNumber(detail.backlogPcs)}</td>
                      <td className="num">{formatNumber(detail.overloadMinutes)}</td>
                      <td>
                        <Badge tone="danger">{detail.allocationStatus}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result && (
            <div>
              <h4 style={{ margin: '0 0 8px' }}>Penjelasan</h4>
              <p className="cell-sub" style={{ margin: 0 }}>
                Keputusan A-05 mengizinkan Admin menyetujui overload dengan alasan eksplisit.
                Endpoint persetujuan belum tersedia, sehingga tombol di bawah tetap disabled.
              </p>
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
            <Button
              variant="secondary"
              leftIcon={<CheckCircle size={15} />}
              disabled
              title={getApprovalReleaseDisabledReasons(result).join('\n')}
            >
              Setujui Overload
            </Button>
            <span className="cell-sub">
              {getApprovalReleaseDisabledReasons(result).slice(0, 1).join(', ')}
            </span>
          </div>
        </section>
      )}

      {activeTab === 'rilis' && (
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
            </Callout>
          )}
          {result && (() => {
            const releaseInfo = getReleaseInfo(result)
            return (
            <>
              <h3 style={{ margin: '0 0 8px' }}>Ringkasan Alokasi & Backlog</h3>
              <div className="stat-grid">
                <StatCard
                  label="Total Demand (pcs)"
                  value={formatNumber(releaseInfo.totalDemand)}
                  icon={ClipboardList}
                  tone="orange"
                />
                <StatCard
                  label="Terallokasi (pcs)"
                  value={formatNumber(releaseInfo.totalAllocated)}
                  icon={Activity}
                  tone="sky"
                />
                <StatCard
                  label="Backlog (pcs)"
                  value={formatNumber(releaseInfo.totalBacklog)}
                  icon={PackageX}
                  tone={releaseInfo.totalBacklog > 0 ? 'red' : 'green'}
                />
                <StatCard
                  label="Overload (menit)"
                  value={formatNumber(releaseInfo.totalOverload)}
                  icon={AlertTriangle}
                  tone={releaseInfo.totalOverload > 0 ? 'red' : 'green'}
                />
              </div>
              {!result.operationalReady && (
                <Callout tone="warning" title="Belum ready untuk rilis">
                  Stage 4 belum dinyatakan siap operasional. Lengkapi master data dan konfigurasi
                  produksi terlebih dahulu.
                </Callout>
              )}
              {result.operationalReady && (
                <Callout tone="info" title="Status rilis">
                  Rencana belum dirilis. Endpoint rilis belum tersedia.
                </Callout>
              )}
              <h4 style={{ margin: '0 0 8px' }}>Status</h4>
              <div className="cell-stack">
                <span className="cell-sub">
                  <Badge tone={result.operationalReady ? 'neutral' : 'warning'}>
                    {result.operationalReady ? 'Ready untuk Rilis' : 'Belum Ready'}
                  </Badge>
                </span>
                <span className="cell-sub">
                  Total yang teralokasi: {formatNumber(result.dailyAllocations.reduce((sum, a) => sum + a.lines.reduce((s, l) => s + l.plannedQtyPcs, 0), 0))} pcs
                </span>
                <span className="cell-sub">
                  Backlog: {formatNumber(result.weeklySummary.totalBacklogPcs)} pcs
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                <Button
                  variant="secondary"
                  leftIcon={<PlayCircle size={15} />}
                  disabled
                  title={getApprovalReleaseDisabledReasons(result).join('\n')}
                >
                  Rilis Produksi
                </Button>
                <span className="cell-sub">
                  {getApprovalReleaseDisabledReasons(result).slice(0, 2).join(', ')}
                </span>
              </div>
            </>
            )
          })()}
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
