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
  approveWeeklyPlan,
  calculateWeeklyPlan,
  describeApprovalError,
  describePersistError,
  describeReleaseError,
  getWeeklyPlan,
  releaseWeeklyPlanToQueue,
  type WeeklyPlanApprovalInput,
  type WeeklyPlanApprovalResponse,
  type WeeklyPlanCalculateResponse,
  type WeeklyPlanReleaseDetail,
  type WeeklyPlanReleaseInput,
  type WeeklyPlanReleaseResponse,
  type WeeklyProductionPlan,
} from '../../lib/weeklyPlanApi'
import { formatNumber, formatDateIndo } from '../../lib/utils'
import type { AllocationStatus, Tone } from '../../types'

const TAB_ITEMS = [
  { value: 'collect', label: 'Qty Collect' },
  { value: 'ringkasan', label: 'Ringkasan Kalkulasi' },
  { value: 'harian', label: 'Alokasi Harian' },
  { value: 'part', label: 'Alokasi Part & Shift' },
  { value: 'backlog', label: 'Backlog' },
  { value: 'tersimpan', label: 'Data Tersimpan' },
  { value: 'persetujuan', label: 'Persetujuan Overload' },
  { value: 'rilis', label: 'Rilis Produksi' },
  { value: 'history', label: 'History' },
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

function formatMinutesAsHours(minutes: number): string {
  return (minutes / 60).toFixed(2)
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
  const { confirm } = useConfirmation()
  const isAdmin = user?.role === 'admin'

  const [plan, setPlan] = useState<WeeklyProductionPlan | null>(null)
  const [result, setResult] = useState<WeeklyPlanCalculateResponse | null>(null)
  const [activeTab, setActiveTab] = useState('ringkasan')
  const [allowPartialBoxes, setAllowPartialBoxes] = useState(false)
  const [collectSearch, setCollectSearch] = useState('')
  const [collectPage, setCollectPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [calculating, setCalculating] = useState(false)
  const [persisting, setPersisting] = useState(false)
  const [approving, setApproving] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Approval state
  const [approvalReason, setApprovalReason] = useState('')
  const [approvalResult, setApprovalResult] = useState<WeeklyPlanApprovalResponse | null>(null)

  // Release state
  const [releaseReason, setReleaseReason] = useState('')
  const [releaseResult, setReleaseResult] = useState<WeeklyPlanReleaseResponse | null>(null)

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
      const response = await calculateWeeklyPlan(id, { allowPartialBoxes })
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

  // Approval handler. Blocked by STAGE4_PERSIST_ACTIVATED gate — no HTTP
  // request is sent while the gate is closed. Reason is required (min 10)
  // only when the plan has overload; the backend enforces this.
  const handleApprove = async () => {
    if (!id || !isAdmin) {
      setError('Hanya Admin yang boleh menyetujui rencana.')
      return
    }
    if (!STAGE4_PERSIST_ACTIVATED) return
    if (result && hasOverload(result) && approvalReason.trim().length < 10) {
      setError('Alasan persetujuan minimal 10 karakter saat ada overload.')
      return
    }
    setApproving(true)
    setError('')
    setNotice('')
    try {
      const input: WeeklyPlanApprovalInput = approvalReason.trim() ? { reason: approvalReason.trim() } : {}
      const response = await approveWeeklyPlan(id, input)
      setApprovalResult(response)
      setApprovalReason('')
      setNotice('Rencana disetujui. Status: approved.')
      await loadPlan()
    } catch (approvalError) {
      setError(describeApprovalError(approvalError))
    } finally {
      setApproving(false)
    }
  }

  // Release handler. Blocked by STAGE4_PERSIST_ACTIVATED gate — no HTTP
  // request is sent while the gate is closed. releaseReason is always
  // required (min 5). Release quantity = plannedQtyPcs; backlog never queued.
  const handleRelease = async () => {
    if (!id || !isAdmin) {
      setError('Hanya Admin yang boleh merilis rencana produksi.')
      return
    }
    if (!STAGE4_PERSIST_ACTIVATED) return
    if (releaseReason.trim().length < 5) {
      setError('Alasan rilis minimal 5 karakter.')
      return
    }
    if (!result?.operationalReady) {
      setError('Rencana belum siap operasional untuk rilis.')
      return
    }
    if (!plan || plan.status !== 'approved') {
      setError('Rencana harus berstatus approved sebelum dirilis.')
      return
    }
    setReleasing(true)
    setError('')
    setNotice('')
    try {
      const input: WeeklyPlanReleaseInput = { releaseReason: releaseReason.trim() }
      const response = await releaseWeeklyPlanToQueue(id, input)
      setReleaseResult(response)
      setReleaseReason('')
      setNotice(`Rilis selesai. ${response.createdQueueItems} QueueItem dibuat.`)
      await loadPlan()
    } catch (releaseError) {
      setError(describeReleaseError(releaseError))
    } finally {
      setReleasing(false)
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
  const released = plan?.status === 'approved' && plan.lines.some((line) =>
    line.days.some((day) => day.releaseKey || day.releasedAt))
  const collectDates = plan
    ? [...new Set(plan.lines.flatMap((line) => line.days.map((day) => day.collectDate.slice(0, 10))))].sort()
    : []
  const collectLines = plan?.lines.filter((line) =>
    line.partNumber.toLowerCase().includes(collectSearch.trim().toLowerCase())
    || line.line.toLowerCase().includes(collectSearch.trim().toLowerCase())) ?? []
  const collectPages = Math.max(1, Math.ceil(collectLines.length / 40))

  return (
    <div className="page weekly-plan-workspace">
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
                 {new Set(plan.lines.map((line) => line.partNumber)).size} part number • {new Set(plan.lines.map((line) => line.line)).size} line
              </span>
              <span className="page-meta__item">
                <Badge tone={plan.status === 'draft' ? 'orange' : plan.status === 'cancelled' ? 'danger' : 'success'}>
                  {released ? 'Released' : plan.status === 'draft' ? 'Draft' : plan.status === 'approved' ? 'Disetujui' : 'Dibatalkan'}
                </Badge>
              </span>
            </>
          )
        }
        actions={
          isAdmin && plan?.status === 'draft' && (
            <div className="weekly-plan-preview-actions">
              <label className="weekly-plan-partial-toggle">
                <input
                  type="checkbox"
                  checked={allowPartialBoxes}
                  onChange={(event) => setAllowPartialBoxes(event.target.checked)}
                />
                Izinkan partial box
              </label>
              <Button
                variant="primary"
                leftIcon={<Calculator size={15} />}
                loading={calculating}
                onClick={() => void handleCalculate()}
              >
                Hitung (Preview)
              </Button>
            </div>
          )
        }
      />

      {error && <Callout tone="danger" title="Gagal">{error}</Callout>}
      {notice && <Callout tone="info" title="Info">{notice}</Callout>}
      {loading && !plan && <Callout tone="info">Memuat data rencana…</Callout>}

      {result && !result.operationalReady && (() => {
        const blockers = result.readinessBlockers ?? []
        const hasMissingCt = blockers.some((b) => b.startsWith('CYCLE_TIME_MISSING:'))
        const hasProvisionalCt = blockers.some((b) => b.startsWith('CYCLE_TIMES_PROVISIONAL'))
        const hasShiftConfig = blockers.some((b) => b.startsWith('SHIFT_CONFIG_') || b.startsWith('NO_ACTIVE_SHIFT'))
        const hasCalendarFallback = blockers.some((b) => b.startsWith('CALENDAR_SOURCE'))
        const hasMasterData = hasMissingCt || result.weeklySummary.daysWithMasterDataMissing > 0
        return (
          <Callout tone="warning" title="Stage 4 belum siap operasional">
            Hasil kalkulasi <strong>belum dapat dipakai sebagai rencana produksi resmi</strong>.
            <div className="cell-stack" style={{ marginTop: 8 }}>
              {hasMissingCt && <span className="cell-sub">Cycle time belum tersedia untuk sebagian part. Lengkapi di menu <a href="/master/cycle-time">Cycle Time &amp; Capacity</a>.</span>}
              {hasProvisionalCt && <span className="cell-sub">Cycle time sudah terisi untuk part provisional, tetapi masih menunggu konfirmasi owner. Jangan isi ulang nilai; tunggu keputusan final.</span>}
              {hasShiftConfig && <span className="cell-sub">Konfigurasi shift belum lengkap/valid (operatorCount/jam kerja/overtime). Lengkapi konfigurasi shift aktif.</span>}
               {hasCalendarFallback && <span className="cell-sub">Kalender produksi masih fallback (belum tersimpan sebagai AppSetting production-calendar); kalkulasi ini hanya preview dan bukan jadwal operasional.</span>}
              {hasMasterData && !hasMissingCt && <span className="cell-sub">Master data produksi belum lengkap untuk sebagian hari/part.</span>}
              {!hasMissingCt && !hasProvisionalCt && !hasShiftConfig && !hasCalendarFallback && !hasMasterData && <span className="cell-sub">Ada blocker readiness lain. Lihat detail blocker pada respons kalkulasi.</span>}
            </div>
          </Callout>
        )
      })()}
      {result && result.operationalReady && (
        <Callout tone="success" title="Master data lengkap">
          Semua hari memiliki master data lengkap. Keputusan bisnis A-02/A-06/A-08 masih
          menunggu, jadi hasil tetap preview dan belum tersimpan.
        </Callout>
      )}
      {result && result.weeklySummary.daysWithOverload > 0 && (
        <Callout tone="danger" title="Overload terdeteksi">
          <AlertTriangle size={13} /> {result.weeklySummary.daysWithOverload} hari melebihi kapasitas
          ({formatMinutesAsHours(totals?.overloadMinutes ?? 0)} jam kelebihan). Backlog total{' '}
          {formatNumber(totals?.backlogPcs ?? 0)} pcs.
        </Callout>
      )}

      {plan && (
        <div className="weekly-plan-overview">
          <StatCard label="Total Demand (pcs)" value={formatNumber(plan.lines.reduce((sum, line) => sum + line.customerCollectQty, 0))} icon={ClipboardList} tone="orange" />
          <StatCard label="Jumlah Line" value={formatNumber(new Set(plan.lines.map((line) => line.line)).size)} icon={Layers} tone="sky" />
          <StatCard label="Jumlah PN" value={formatNumber(new Set(plan.lines.map((line) => line.partNumber)).size)} icon={Activity} tone="purple" />
        </div>
      )}
      <Tabs items={TAB_ITEMS} value={activeTab} onChange={setActiveTab} ariaLabel="Tab detail rencana" />

      {activeTab === 'collect' && plan && (
        <section className="card weekly-plan-panel">
          <div className="weekly-plan-section-head">
            <div>
              <h2>Qty Collect tersimpan</h2>
              <p className="cell-sub">Demand berdasarkan tanggal collect. Angka ini tersimpan; alokasi preview terpisah.</p>
            </div>
            <input className="input" type="search" value={collectSearch}
              onChange={(event) => { setCollectSearch(event.target.value); setCollectPage(1) }}
              placeholder="Cari PN atau line" aria-label="Cari PN atau line" />
          </div>
          <div className="weekly-plan-qty-grid" role="region" tabIndex={0} aria-label="Qty Collect per Part Number dan tanggal">
            <table className="data-table table-compact" style={{ minWidth: 420 + collectDates.length * 110 }}>
              <thead><tr>
                <th scope="col">Part Number</th><th scope="col">Production Line</th>
                {collectDates.map((date) => <th scope="col" className="num" key={date}>{formatDateIndo(date)}</th>)}
                <th scope="col" className="num">Total (pcs)</th>
              </tr></thead>
              <tbody>
                {collectLines.slice((collectPage - 1) * 40, collectPage * 40).map((line) => (
                  <tr key={line.id}>
                  <th scope="row" className="mono">{line.partNumber}</th><td>{line.line}</td>
                    {collectDates.map((date) => <td className="num mono" key={date}>
                      {line.days.find((day) => day.collectDate.slice(0, 10) === date)?.customerCollectQty ?? '—'}
                    </td>)}
                    <td className="num mono strong">{formatNumber(line.customerCollectQty)}</td>
                  </tr>
                ))}
                {collectLines.length === 0 && <tr><td colSpan={collectDates.length + 3}>Tidak ada Part Number sesuai pencarian.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="weekly-plan-pagination">
            <span>{collectLines.length} PN • halaman {collectPage}/{collectPages}</span>
            <Button variant="secondary" size="sm" disabled={collectPage === 1} onClick={() => setCollectPage((page) => page - 1)}>Sebelumnya</Button>
            <Button variant="secondary" size="sm" disabled={collectPage >= collectPages} onClick={() => setCollectPage((page) => page + 1)}>Berikutnya</Button>
          </div>
        </section>
      )}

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
                <StatCard label="Full boxes" value={formatNumber(result.dailyAllocations.reduce((sum, day) => sum + day.lines.reduce((lineSum, line) => lineSum + line.fullKanbanCount, 0), 0))} icon={Layers} tone="sky" />
                <StatCard label="Partial boxes" value={formatNumber(result.dailyAllocations.reduce((sum, day) => sum + day.lines.reduce((lineSum, line) => lineSum + line.partialKanbanCount, 0), 0))} icon={PackageX} tone="orange" />
                <StatCard label="Overtime (jam)" value={formatMinutesAsHours(totals.overtimeMinutes)} icon={Clock} tone={totals.overtimeMinutes > 0 ? 'red' : 'green'} />
                <StatCard label="Spare (jam)" value={formatMinutesAsHours(totals.spareMinutes)} icon={Clock} tone="green" />
                <StatCard label="Overload (jam)" value={formatMinutesAsHours(totals.overloadMinutes)} icon={AlertTriangle} tone={totals.overloadMinutes > 0 ? 'red' : 'green'} />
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
                    Total durasi terpakai: {formatMinutesAsHours(result.weeklySummary.totalMinutes)} jam
                  </span>
                  <span className="cell-sub">
                    Backlog: {formatNumber(result.weeklySummary.totalBacklogPcs)} pcs ({formatMinutesAsHours(result.weeklySummary.totalBacklogMinutes)} jam)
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
                        acc.totalMinutes += l.totalMinutes
                        return acc
                      },
                      { planned: 0, s1: 0, s2: 0, backlog: 0, totalMinutes: 0 },
                    )
                    return (
                      <div key={line.id} className="cell-stack" style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
                        <span className="cell-main mono strong">{line.partNumber}</span>
                        <Badge tone={line.masterDataStatus === 'OK' ? 'success' : 'warning'}>
                          {line.masterDataStatus === 'OK' ? 'Master data OK' : 'Master data kurang'}
                        </Badge>
                        <span className="cell-sub">
                          durasi {formatMinutesAsHours(agg.totalMinutes)} jam • demand {formatNumber(line.customerCollectQty)} pcs • planned {formatNumber(agg.planned)} pcs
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
                <StatCard label="Overload (jam)" value={formatMinutesAsHours(totals.overloadMinutes)} icon={AlertTriangle} tone={totals.overloadMinutes > 0 ? 'red' : 'green'} />
                <StatCard label="Spare (jam)" value={formatMinutesAsHours(totals.spareMinutes)} icon={Clock} tone="green" />
              </div>

              <span className="cell-sub">
                Backlog adalah pcs yang tidak teralokasi. Spare adalah sisa kapasitas dalam jam.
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
                      <span>Normal (jam) <strong>{formatMinutesAsHours(alloc.normalMinutes)}</strong></span>
                      <span>Overtime (jam) <strong>{formatMinutesAsHours(alloc.overtimeMinutes)}</strong></span>
                      <span>Spare normal (jam) <strong>{formatMinutesAsHours(alloc.normalSpareMinutes)}</strong></span>
                      <span>Spare overtime (jam) <strong>{formatMinutesAsHours(alloc.overtimeSpareMinutes)}</strong></span>
                      <span>Total spare (jam) <strong>{formatMinutesAsHours(alloc.totalSpareMinutes)}</strong></span>
                      <span>Overload (jam) <strong>{formatMinutesAsHours(alloc.overloadMinutes)}</strong></span>
                      <span>Total durasi hari (jam) <strong>{formatMinutesAsHours(alloc.totalMinutes)}</strong></span>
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
                            <th className="num">Total jam line</th>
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
                              <td className="num">{formatMinutesAsHours(line.totalMinutes)}</td>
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
                            <td className="num"><strong>{formatMinutesAsHours(alloc.totalMinutes)}</strong></td>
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
                        <div className="table-wrap" role="region" tabIndex={0} aria-label={`Alokasi part dan shift ${formatDateIndo(alloc.collectDate)}`}>
                          <table className="data-table table-compact">
                            <thead>
                              <tr>
                                <th>Part number</th>
                                <th>Cycle time (detik/pcs)</th>
                                <th>Shift tujuan</th>
                                <th className="num">Pcs</th>
                                <th className="num">Kanban</th>
                                <th className="num">Total jam</th>
                                <th className="num">Normal (jam)</th>
                                <th className="num">Overtime (jam)</th>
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
                                  <td className="num">{row.cycleTimeSeconds === null ? '—' : formatNumber(row.cycleTimeSeconds)}</td>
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
                                  <td className="num">{formatMinutesAsHours(row.totalMinutes)}</td>
                                  <td className="num">{formatMinutesAsHours(row.normalMinutes)}</td>
                                  <td className="num">{formatMinutesAsHours(row.overtimeMinutes)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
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

      {activeTab === 'backlog' && (
        <section className="card weekly-plan-panel">
          <h2>Backlog</h2>
          <p className="cell-sub">Unit belum teralokasi tidak masuk antrean produksi. Hasil di bawah hanya preview.</p>
          {!result && <Callout tone="info">Jalankan Hitung (Preview) untuk melihat backlog per part.</Callout>}
          {result && (
            <>
              <div className="weekly-plan-result-grid">
                <StatCard label="Backlog (pcs)" value={formatNumber(totals?.backlogPcs ?? 0)} icon={PackageX} tone={totals?.backlogPcs ? 'red' : 'green'} />
                <StatCard label="Overload (jam)" value={formatMinutesAsHours(totals?.overloadMinutes ?? 0)} icon={AlertTriangle} tone={totals?.overloadMinutes ? 'red' : 'green'} />
              </div>
              <div className="table-wrap" role="region" tabIndex={0} aria-label="Backlog per tanggal dan part">
                <table className="data-table table-compact">
                  <thead><tr><th scope="col">Tanggal collect</th><th scope="col">Part Number</th><th scope="col">Production Line</th><th scope="col" className="num">Pcs</th><th scope="col" className="num">Kanban</th><th scope="col" className="num">Total jam</th></tr></thead>
                  <tbody>
                    {result.dailyAllocations.flatMap((alloc) => backlogRows(alloc, result.plan.lines).map((row) => (
                      <tr key={`${alloc.collectDate}-${row.key}`}>
                        <td>{formatDateIndo(alloc.collectDate)}</td><th scope="row" className="mono">{row.partNumber}</th>
                        <td>{row.lineName ?? '—'}</td><td className="num">{formatNumber(row.pcs)}</td>
                        <td className="num">{formatNumber(row.unitCount)}</td><td className="num">{formatMinutesAsHours(row.totalMinutes)}</td>
                      </tr>
                    )))}
                    {!result.dailyAllocations.some((alloc) => backlogRows(alloc, result.plan.lines).length > 0) && (
                      <tr><td colSpan={6}>Tidak ada backlog dalam preview.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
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
                  <Badge tone={plan.status === 'draft' ? 'orange' : plan.status === 'cancelled' ? 'danger' : 'success'}>
                    {released ? 'Released' : plan.status === 'draft' ? 'Draft' : plan.status === 'approved' ? 'Disetujui' : 'Dibatalkan'}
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
                      <StatCard label="Overload tersimpan (jam)" value={formatMinutesAsHours(savedTotals.overloadMinutes)} icon={AlertTriangle} tone={savedTotals.overloadMinutes > 0 ? 'red' : 'green'} />
                    </div>

                    <span className="cell-sub">
                      S1 dan S2 tampil sebagai total jam per shift sesuai data yang disimpan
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
                            <th className="num">S1 (jam)</th>
                            <th className="num">S2 (jam)</th>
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
                              <td className="num">{row.s1TotalMinutes === null ? '—' : formatMinutesAsHours(row.s1TotalMinutes)}</td>
                              <td className="num">{row.s2TotalMinutes === null ? '—' : formatMinutesAsHours(row.s2TotalMinutes)}</td>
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
              jadi persetujuan overload belum diaktifkan.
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
                label="Overload (jam)"
                value={formatMinutesAsHours(getOverloadInfo(result).totalOverloadMinutes)}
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
                    <th className="num">Overload (jam)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {getOverloadInfo(result).allocationDetails.map((detail, key) => (
                    <tr key={key}>
                      <td>{detail.productionDate ? formatDateIndo(detail.productionDate) : '—'}</td>
                      <td className="num">{formatNumber(detail.plannedQtyPcs)}</td>
                      <td className="num">{formatNumber(detail.backlogPcs)}</td>
                      <td className="num">{formatMinutesAsHours(detail.overloadMinutes)}</td>
                      <td>
                        <Badge tone="danger">{detail.allocationStatus}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {isAdmin && result && result.operationalReady && (
            <div style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
              <h4 style={{ margin: '0 0 8px' }}>Persetujuan Overload</h4>
              <div className="cell-stack">
                <span className="cell-sub">
                  Alasan persetujuan {hasOverload(result) ? '(wajib, minimal 10 karakter saat ada overload)' : '(opsional)'}
                </span>
                <textarea
                  id="approvalReason"
                  className="input"
                  value={approvalReason}
                  onChange={(e) => setApprovalReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="Alasan persetujuan overload…"
                  disabled={approving || !STAGE4_PERSIST_ACTIVATED}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                  <Button
                    variant="secondary"
                    leftIcon={<CheckCircle size={15} />}
                    loading={approving}
                    onClick={handleApprove}
                    disabled={!STAGE4_PERSIST_ACTIVATED || approving || (hasOverload(result) && approvalReason.trim().length < 10)}
                    title={!STAGE4_PERSIST_ACTIVATED
                      ? 'Stage 4 belum diaktifkan: migrasi produksi dan keputusan A-02/A-06/A-08 pending.'
                      : getApprovalReleaseDisabledReasons(result).join('\n')}
                  >
                    Setujui Overload
                  </Button>
                  {hasOverload(result) && approvalReason.trim().length > 0 && approvalReason.trim().length < 10 && (
                    <span className="cell-sub" style={{ color: 'var(--danger)', alignSelf: 'center' }}>
                      Minimal 10 karakter
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
          {isAdmin && result && approvalResult && (
            <Callout tone="success" title="Persetujuan berhasil">
              <strong>Disetujui oleh:</strong> {approvalResult.plan.approvedByName}{' '}
              <strong>Pada:</strong> {approvalResult.plan.approvedAt ? formatDateIndo(approvalResult.plan.approvedAt) : '—'}
              {approvalResult.plan.approvalReason && (
                <> <strong>Alasan:</strong> {approvalResult.plan.approvalReason} </>
              )}
              <br />
              <strong>Overload disetujui:</strong> {approvalResult.plan.approvedOverload ? 'Ya' : 'Tidak'}
            </Callout>
          )}
          {!isAdmin && result && (
            <Callout tone="info" title="Akses terbatas">
              Hanya Admin yang melihat kontrol persetujuan. Leader/Operator: monitoring saja.
            </Callout>
          )}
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
                  label="Backlog (pcs) — tidak masuk QueueItem"
                  value={formatNumber(releaseInfo.totalBacklog)}
                  icon={PackageX}
                  tone={releaseInfo.totalBacklog > 0 ? 'red' : 'green'}
                />
                <StatCard
                  label="Overload (jam)"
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
              {result.operationalReady && plan?.status !== 'approved' && (
                <Callout tone="warning" title="Belum disetujui">
                  Rencana harus berstatus approved sebelum dapat dirilis ke antrean produksi.
                </Callout>
              )}
              {result.operationalReady && plan?.status === 'approved' && (
                <Callout tone="info" title="Master data siap; rilis tetap terkunci">
                  Rencana approved, tetapi Stage 4 belum diaktifkan. Rilis kuantitas = plannedQtyPcs per hari.
                  Backlog tidak dimasukkan ke QueueItem.
                </Callout>
              )}
              <h4 style={{ margin: '0 0 8px' }}>Pratinjau Rilis per Part & Tanggal</h4>
              {result.dailyAllocations.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table table-compact">
                    <thead>
                      <tr>
                        <th>Part Number</th>
                        <th>Collect Date</th>
                        <th>Production Date</th>
                        <th>Target Shift</th>
                        <th className="num">Planned Qty (pcs)</th>
                        <th className="num">Backlog (pcs)</th>
                        <th className="num">Kanban (qty/kanban: {plan?.lines[0]?.qtyPerKanban ?? '—'})</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.dailyAllocations.flatMap((alloc) =>
                        alloc.lines.map((line, idx) => {
                          const dayPlanned = line.plannedQtyPcs
                          const dayBacklog = line.backlogPcs
                          const qtyPerKanban = plan?.lines.find((pl) => pl.partNumber === line.partNumber)?.qtyPerKanban ?? 1
                          const numKanbans = dayPlanned > 0 ? Math.ceil(dayPlanned / qtyPerKanban) : 0
                          return (
                            <tr key={`${alloc.collectDate}-${line.lineId}-${idx}`}>
                              <td>{line.partNumber}</td>
                              <td>{formatDateIndo(alloc.collectDate)}</td>
                              <td>{alloc.productionDate ? formatDateIndo(alloc.productionDate) : '—'}</td>
                              <td className="num">{alloc.targetShift ?? '—'}</td>
                              <td className="num">{formatNumber(dayPlanned)}</td>
                              <td className="num">{formatNumber(dayBacklog)}</td>
                              <td className="num">{numKanbans}</td>
                              <td><Badge tone={alloc.allocationStatus === 'OVERLOAD' ? 'danger' : alloc.allocationStatus === 'OK' ? 'success' : 'warning'}>{alloc.allocationStatus}</Badge></td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="cell-stack" style={{ marginTop: 8 }}>
                <span className="cell-sub">
                  Total rilis: {formatNumber(releaseInfo.totalAllocated)} pcs ({releaseInfo.allocatedDays} hari)
                </span>
                <span className="cell-sub">
                  Estimasi QueueItem: {result.dailyAllocations.flatMap((a) => a.lines).reduce((s, l) => s + Math.ceil(l.plannedQtyPcs / (plan?.lines.find((pl) => pl.partNumber === l.partNumber)?.qtyPerKanban ?? 1)), 0)}
                </span>
                <span className="cell-sub" style={{ color: 'var(--muted)' }}>
                  Backlog {formatNumber(releaseInfo.totalBacklog)} pcs tidak dirilis ke antrean.
                </span>
              </div>
              {isAdmin && result && result.operationalReady && plan?.status === 'approved' && (
                <div style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                  <h4 style={{ margin: '0 0 8px' }}>Rilis Produksi ke Antrean</h4>
                  <div className="cell-stack">
                    <span className="cell-sub">
                      Alasan rilis (wajib, minimal 5 karakter)
                    </span>
                    <textarea
                      id="releaseReason"
                      className="input"
                      value={releaseReason}
                      onChange={(e) => setReleaseReason(e.target.value)}
                      rows={3}
                      maxLength={200}
                      placeholder="Alasan rilis ke antrean produksi…"
                      disabled={releasing || !STAGE4_PERSIST_ACTIVATED}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                      <Button
                        variant="secondary"
                        leftIcon={<PlayCircle size={15} />}
                        loading={releasing}
                        onClick={handleRelease}
                        disabled={!STAGE4_PERSIST_ACTIVATED || releasing || releaseReason.trim().length < 5}
                        title={!STAGE4_PERSIST_ACTIVATED
                          ? 'Stage 4 belum diaktifkan: migrasi produksi dan keputusan A-02/A-06/A-08 pending.'
                          : getApprovalReleaseDisabledReasons(result).join('\n')}
                      >
                        Rilis Produksi
                      </Button>
                      {releaseReason.trim().length > 0 && releaseReason.trim().length < 5 && (
                        <span className="cell-sub" style={{ color: 'var(--danger)', alignSelf: 'center' }}>
                          Minimal 5 karakter
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {isAdmin && result && releaseResult && (
                <Callout tone="success" title="Rilis berhasil">
                  <strong>Batch:</strong> {releaseResult.releaseBatch}{' '}
                  <strong>Hari dirilis:</strong> {releaseResult.releasedDays}{' '}
                  <strong>QueueItem dibuat:</strong> {releaseResult.createdQueueItems}
                  <br />
                  {releaseResult.details.length > 0 && (
                    <details style={{ marginTop: 8 }}>
                      <summary className="cell-sub">Detail per hari ({releaseResult.details.length} entri)</summary>
                      <div style={{ overflowX: 'auto', marginTop: 8 }}>
                        <table className="data-table table-compact">
                          <thead>
                            <tr>
                              <th>Part Number</th>
                              <th>Collect Date</th>
                              <th>Production Date</th>
                              <th className="num">Planned (pcs)</th>
                              <th className="num">Backlog (pcs)</th>
                              <th className="num">Released (pcs)</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {releaseResult.details.map((d: WeeklyPlanReleaseDetail, i: number) => (
                              <tr key={i}>
                                <td>{d.partNumber}</td>
                                <td>{formatDateIndo(d.collectDate)}</td>
                                <td>{formatDateIndo(d.productionDate)}</td>
                                <td className="num">{formatNumber(d.plannedQtyPcs)}</td>
                                <td className="num">{formatNumber(d.backlogPcs)}</td>
                                <td className="num">{formatNumber(d.releasedQty)}</td>
                                <td>
                                  <Badge
                                    tone={
                                      d.status === 'success' ? 'success' :
                                      d.status === 'no-release-needed' ? 'neutral' : 'danger'
                                    }
                                  >
                                    {d.status}
                                  </Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}
                </Callout>
              )}
              {!isAdmin && result && (
                <Callout tone="info" title="Akses terbatas">
                  Hanya Admin yang melihat kontrol rilis. Leader/Operator: monitoring saja.
                </Callout>
              )}
            </>
            )
          })()}
        </section>
      )}

      {activeTab === 'history' && plan && (
        <section className="card weekly-plan-panel">
          <h2>Riwayat rencana</h2>
          <dl className="weekly-plan-history">
            <div><dt>Dibuat</dt><dd>{formatDateIndo(plan.createdAt)} oleh {plan.createdByName}</dd></div>
            <div><dt>Perubahan terakhir</dt><dd>{formatDateIndo(plan.updatedAt)} • revisi {plan.revision}</dd></div>
            {plan.approvedAt && <div><dt>Disetujui</dt><dd>{formatDateIndo(plan.approvedAt)} oleh {plan.approvedByName ?? '—'}{plan.approvalReason ? ` • ${plan.approvalReason}` : ''}</dd></div>}
            {released && <div><dt>Dirilis</dt><dd>{plan.lines.flatMap((line) => line.days).filter((day) => day.releasedAt).length} baris tanggal telah dirilis.</dd></div>}
            {plan.cancelledAt && <div><dt>Dibatalkan</dt><dd>{formatDateIndo(plan.cancelledAt)} oleh {plan.cancelledByName ?? '—'}{plan.cancelReason ? ` • ${plan.cancelReason}` : ''}</dd></div>}
          </dl>
        </section>
      )}

      {plan?.status === 'cancelled' && (
        <Callout tone="danger" title="Rencana dibatalkan">
          Rencana ini dibatalkan{plan.cancelReason ? `: ${plan.cancelReason}` : ''} oleh {plan.cancelledByName ?? '—'} pada {plan.cancelledAt ? formatDateIndo(plan.cancelledAt) : '—'}. Kalkulasi tidak tersedia.
          <Layers size={12} /> <Activity size={12} />
        </Callout>
      )}
    </div>
  )
}
