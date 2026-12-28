import { Activity, AlertTriangle, Ban, Calculator, Calendar, ClipboardList, Clock, Edit, Layers, PackageX, RefreshCw, Save, CheckCircle, PlayCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { Tabs } from '../../components/ui/Tabs'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { ApiError, describeApiError } from '../../lib/api'
import { planDayDemand } from '../../lib/dailyAllocationView'
import { backlogRows, buildWeeklyShiftView } from '../../lib/partShiftView'
import {
  activeWeeklyPlanDays,
  activeWeeklyPlanLineDemand,
  activeWeeklyPlanLines,
  savedDayRows,
  savedPlanDayTotals,
  savedPlanTotals,
} from '../../lib/savedPlanView'
import {
  canEditWeeklyPlan,
  getWeeklyPlanDetailTabs,
  getOverloadInfo,
  getReleaseInfo,
  getApprovalReleaseDisabledReasons,
  hasOverload,
  summarizeWeeklyPlanReadiness,
  getWeeklyPlanScheduleStatus,
  isRobotGPilotPlan,
} from '../../lib/approvalReleaseView'
import {
  approveWeeklyPlan,
  calculateWeeklyPlan,
  describeApprovalError,
  describePersistError,
  describeReleaseError,
  describeScheduleError,
  getWeeklyPlanEligibleOperators,
  getWeeklyPlan,
  getWeeklyPlanHistory,
  getWeeklyPlanOperationsStatus,
  getWeeklyPlanProgress,
  releaseWeeklyPlanToQueue,
  scheduleWeeklyPlanToQueue,
  type WeeklyPlanApprovalInput,
  type WeeklyPlanApprovalResponse,
  type WeeklyPlanCalculateResponse,
  type WeeklyPlanReleaseDetail,
  type WeeklyPlanReleaseInput,
  type WeeklyPlanReleaseResponse,
  type WeeklyPlanScheduleInput,
  type WeeklyPlanHistoryResponse,
  type WeeklyPlanEligibleOperatorsResponse,
  type WeeklyProductionPlan,
  type WeeklyPlanProgressResponse,
  type WeeklyPlanCancelItemsResponse,
} from '../../lib/weeklyPlanApi'
import {
  formatWeeklyPlanHistoryChange,
  formatWeeklyPlanHistorySummary,
  formatWeeklyPlanHistoryTime,
} from '../../lib/weeklyPlanHistoryView'
import { formatProgressPercent } from '../../lib/weeklyPlanProgressView'
import { formatNumber, formatDateIndo } from '../../lib/utils'
import { isWeeklyPlanUatGateEnabled } from '../../lib/weeklyPlanUatGate'
import { runOneShotPreview } from '../../lib/weeklyPlanLib'
import { WeeklyPlanShiftCards } from './WeeklyPlanShiftCards'
import { CancelWeeklyPlanItemsDialog } from '../../components/weekly-plan/CancelWeeklyPlanItemsDialog'
import type { AllocationStatus, Tone } from '../../types'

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
  KANBAN_FORCED_OVERTIME: 'Lembur wajib Kanban',
  OVERLOAD: 'Overload',
  NO_ACTIVE_SHIFT: 'Tanpa Shift Aktif',
}

const historyActionLabels: Record<string, string> = {
  create: 'Rencana dibuat',
  edit: 'Rencana diubah',
  persist: 'Alokasi disimpan',
  overwrite: 'Alokasi ditimpa',
  approve: 'Rencana disetujui',
  release: 'Rencana dirilis',
  cancel: 'Rencana dibatalkan',
  'cancel-queue-items': 'Antrean dibatalkan sebagian',
}

// Keep Stage 4 operations closed until separately approved for activation.
const STAGE4_PERSIST_ACTIVATED = isWeeklyPlanUatGateEnabled(import.meta.env.MODE, import.meta.env.VITE_WPC_UAT_STAGE4)

function formatMinutesAsHours(minutes: number): string {
  return (minutes / 60).toFixed(2)
}

export function WeeklyPlanDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { confirm } = useConfirmation()
  const isAdmin = user?.role === 'admin'
  const isLeader = user?.role === 'leader'

  const [plan, setPlan] = useState<WeeklyProductionPlan | null>(null)
  const [result, setResult] = useState<WeeklyPlanCalculateResponse | null>(null)
  const [progress, setProgress] = useState<WeeklyPlanProgressResponse | null>(null)
  const [activeTab, setActiveTab] = useState('ringkasan')
  const [collectSearch, setCollectSearch] = useState('')
  const [collectPage, setCollectPage] = useState(1)
  const [history, setHistory] = useState<WeeklyPlanHistoryResponse | null>(null)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyRetry, setHistoryRetry] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [eligibleOperators, setEligibleOperators] = useState<WeeklyPlanEligibleOperatorsResponse | null>(null)
  const [eligibleOperatorsLoading, setEligibleOperatorsLoading] = useState(false)
  const [eligibleOperatorsError, setEligibleOperatorsError] = useState('')
  const [progressLoading, setProgressLoading] = useState(false)
  const [cancelItemsOpen, setCancelItemsOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [operationsEnabled, setOperationsEnabled] = useState<boolean | null>(null)
  const [calculating, setCalculating] = useState(false)
  const calculationInFlightRef = useRef(false)
  const eligibleOperatorsLoadedPlanRef = useRef<string | null>(null)
  const eligibleOperatorsRequestRef = useRef<{
    planId: string
    promise: Promise<WeeklyPlanEligibleOperatorsResponse>
  } | null>(null)
  const activePlanIdRef = useRef(id)
  activePlanIdRef.current = id
  const activePlanLines = plan ? activeWeeklyPlanLines(plan.lines) : []
  const released = plan?.status === 'approved' && activePlanLines.some((line) =>
    activeWeeklyPlanDays(line.days).some((day) => day.releaseKey || day.releasedAt))
  const [persisting, setPersisting] = useState(false)
  const [approving, setApproving] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [previewStale, setPreviewStale] = useState(false)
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

  const loadEligibleOperators = useCallback(async () => {
    if (!id || !isAdmin || eligibleOperatorsLoadedPlanRef.current === id ||
        eligibleOperatorsRequestRef.current?.planId === id) return
    const planId = id
    const promise = getWeeklyPlanEligibleOperators(planId)
    const request = { planId, promise }
    eligibleOperatorsRequestRef.current = request
    setEligibleOperatorsLoading(true)
    setEligibleOperatorsError('')
    try {
      const data = await promise
      if (eligibleOperatorsRequestRef.current === request && activePlanIdRef.current === planId) {
        setEligibleOperators(data)
        eligibleOperatorsLoadedPlanRef.current = planId
      }
    } catch (operatorsError) {
      if (eligibleOperatorsRequestRef.current === request && activePlanIdRef.current === planId) {
        setEligibleOperatorsError(describeApiError(operatorsError, 'Gagal memuat User Skill.'))
      }
    } finally {
      if (eligibleOperatorsRequestRef.current === request) {
        eligibleOperatorsRequestRef.current = null
        if (activePlanIdRef.current === planId) setEligibleOperatorsLoading(false)
      }
    }
  }, [id, isAdmin])

  const loadProgress = useCallback(async () => {
    if (!id) return
    const planId = id
    setProgressLoading(true)
    try {
      const data = await getWeeklyPlanProgress(planId)
      if (activePlanIdRef.current === planId) setProgress(data)
    } catch (progressError) {
      // Progress is optional; don't show errors
    } finally {
      if (activePlanIdRef.current === planId) setProgressLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadPlan()
  }, [loadPlan])

  const handleItemsCancelled = useCallback((response: WeeklyPlanCancelItemsResponse) => {
    setProgress(response.progress)
    setNotice(`${response.cancelled.length} item antrean dibatalkan.`)
    setError('')
    setHistoryRetry((retry) => retry + 1)
    void loadPlan()
    void loadProgress()
  }, [loadPlan, loadProgress])

  useEffect(() => {
    setProgress(null)
    setProgressLoading(false)
    setCancelItemsOpen(false)
  }, [id])

  useEffect(() => {
    if (!plan) return
    void loadProgress()
  }, [plan, loadProgress])

  useEffect(() => {
    let active = true
    void getWeeklyPlanOperationsStatus()
      .then((status) => {
        if (active) setOperationsEnabled(status.operationsEnabled)
      })
      .catch(() => {
        if (active) setOperationsEnabled(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    eligibleOperatorsLoadedPlanRef.current = null
    eligibleOperatorsRequestRef.current = null
    setEligibleOperators(null)
    setEligibleOperatorsLoading(false)
    setEligibleOperatorsError('')
  }, [id])

  const handleCalculate = async () => {
    if (!id || !isAdmin) {
      setError('Hanya Admin yang boleh menjalankan kalkulasi.')
      return
    }
    const request = runOneShotPreview(false, calculationInFlightRef, () => undefined, () => calculateWeeklyPlan(id))
    if (!request) return
    setCalculating(true)
    setError('')
    setNotice('')
    try {
      const response = await request
      setResult(response)
      setPreviewStale(false)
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
      setNotice('Rencana disetujui.')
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
      setNotice('Rilis selesai.')
      await loadPlan()
    } catch (releaseError) {
      setError(describeReleaseError(releaseError))
    } finally {
      setReleasing(false)
    }
  }

  const handleSchedule = async () => {
    if (!id || !isAdmin) {
      setError('Hanya Admin yang boleh menjadwalkan rencana.')
      return
    }
    if (!STAGE4_PERSIST_ACTIVATED) return
    if (!plan || plan.status !== 'draft' || !isRobotGPilotPlan(plan)) {
      setError('Aksi ini hanya tersedia untuk draft Assy Robot G.')
      return
    }
    if (!result?.operationalReady || !result.previewFingerprint || previewStale) {
      if (previewStale || !result?.previewFingerprint) {
        setError('Data produksi berubah. Hitung ulang sebelum menjadwalkan.')
        return
      }
      setError('Prasyarat produksi belum terpenuhi untuk penjadwalan.')
      return
    }
    if (releaseReason.trim().length < 5) {
      setError('Alasan penjadwalan minimal 5 karakter.')
      return
    }
    if (hasOverload(result) && approvalReason.trim().length < 10) {
      setError('Alasan persetujuan overload minimal 10 karakter.')
      return
    }
    const confirmed = await confirm({
      title: 'Simpan dan jadwalkan ke Antrean Assy?',
      message: 'Server akan menghitung ulang revisi preview, menyimpan snapshot, menyetujui, lalu menerbitkan unit teralokasi. Backlog tidak diterbitkan.',
      confirmLabel: 'Simpan & jadwalkan',
    })
    if (!confirmed) return

    setScheduling(true)
    setError('')
    setNotice('')
    try {
      const input: WeeklyPlanScheduleInput = {
        expectedRevision: result.plan.revision,
        previewFingerprint: result.previewFingerprint,
        releaseReason: releaseReason.trim(),
        releaseKey: `${id}:${result.plan.revision}`,
        ...(approvalReason.trim() ? { approvalReason: approvalReason.trim() } : {}),
      }
      const response = await scheduleWeeklyPlanToQueue(id, input)
      setReleaseResult(response)
      setReleaseReason('')
      setApprovalReason('')
      setNotice('Jadwal diterbitkan ke Antrean Assy.')
      await loadPlan()
    } catch (scheduleError) {
      if (scheduleError instanceof ApiError && scheduleError.status === 409 &&
          scheduleError.details && typeof scheduleError.details === 'object') {
        const code = Reflect.get(scheduleError.details, 'code')
        if (code === 'WEEKLY_PLAN_PREVIEW_STALE' || code === 'WEEKLY_PLAN_REVISION_CONFLICT') {
          setPreviewStale(true)
        }
      }
      setError(describeScheduleError(scheduleError))
    } finally {
      setScheduling(false)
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
      for (const line of alloc.lines) {
        s1Pcs += line.s1Pcs
        s2Pcs += line.s2Pcs
      }
    }
    for (const line of result.plan.lines) demandPcs += line.customerCollectQty
    return { demandPcs, allocatedPcs, backlogPcs, s1Pcs, s2Pcs, overtimeMinutes, spareMinutes, overloadMinutes }
  }, [result])
  const unallocatedRows = useMemo(() => {
    if (!result) return []
    return result.dailyAllocations.flatMap((allocation) => backlogRows(allocation, result.plan.lines))
  }, [result])
  const roundingRows = useMemo(() => {
    if (!result) return []
    return result.dailyAllocations.flatMap((allocation) =>
      allocation.lines.flatMap((line) => {
        const customerCollectQty = planDayDemand(result.plan.lines, line.lineId, allocation.collectDate)
        if (customerCollectQty <= 0 || line.roundingPcs === 0) return []
        return [{
          key: `${allocation.collectDate}-${line.lineId}`,
          collectDate: allocation.collectDate,
          partNumber: line.partNumber,
          customerCollectQty,
          roundedTargetPcs: line.roundedTargetPcs,
          roundingPcs: line.roundingPcs,
        }]
      }),
    )
  }, [result])

  const period = plan
    ? `${formatDateIndo(plan.periodStart)} – ${formatDateIndo(plan.periodEnd)}`
    : ''
  const hasSavedAllocation = plan ? savedDayRows(plan.lines).length > 0 : false
  const scheduleStatus = plan ? getWeeklyPlanScheduleStatus({
    planStatus: plan.status,
    hasPreview: result !== null,
    hasSavedAllocation,
    released,
    operationsEnabled,
  }) : null
  const collectDates = plan
    ? [...new Set(activePlanLines.flatMap((line) =>
      activeWeeklyPlanDays(line.days).map((day) => day.collectDate.slice(0, 10))))].sort()
    : []
  const collectLines = activePlanLines.filter((line) =>
    line.partNumber.toLowerCase().includes(collectSearch.trim().toLowerCase())
    || line.line.toLowerCase().includes(collectSearch.trim().toLowerCase())) ?? []
  const collectPages = Math.max(1, Math.ceil(collectLines.length / 40))
  const readiness = result ? summarizeWeeklyPlanReadiness(result) : null
  const isRobotGPilot = isRobotGPilotPlan(plan)
  const canCancelPartial = (isAdmin || isLeader) && plan?.status === 'approved' && released &&
    !!progress?.released && progress.totals.plannedUnits > 0
  const canEditCurrentPlan = !!plan && canEditWeeklyPlan(
    plan.status,
    isRobotGPilot,
    hasSavedAllocation,
    released,
  )
  const stage4OperationsEnabled = !released && STAGE4_PERSIST_ACTIVATED && result?.operationalReady === true
  const detailTabs = getWeeklyPlanDetailTabs(
    stage4OperationsEnabled,
    plan ? savedDayRows(plan.lines).length > 0 : false,
  )
  const visibleTab = detailTabs.some((tab) => tab.value === activeTab)
    ? activeTab
    : detailTabs[0]?.value ?? ''

  useEffect(() => {
    if (visibleTab && visibleTab !== activeTab) setActiveTab(visibleTab)
  }, [activeTab, visibleTab])

  useEffect(() => {
    if (!id || !isAdmin || visibleTab !== 'history') return
    let active = true
    setHistory(null)
    setHistoryError('')
    setHistoryLoading(true)
    getWeeklyPlanHistory(id, historyPage, 20)
      .then((data) => {
        if (active) setHistory(data)
      })
      .catch((historyLoadError) => {
        if (active) setHistoryError(describeApiError(historyLoadError, 'Riwayat gagal dimuat.'))
      })
      .finally(() => {
        if (active) setHistoryLoading(false)
      })
    return () => { active = false }
  }, [historyPage, historyRetry, id, isAdmin, visibleTab])

  useEffect(() => {
    setHistoryPage(1)
  }, [id])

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
                  {new Set(activePlanLines.map((line) => line.partNumber)).size} part number • {new Set(activePlanLines.map((line) => line.line)).size} line
              </span>
              <span className="page-meta__item">
                <Badge tone={plan.status === 'draft' ? 'orange' : plan.status === 'cancelled' ? 'danger' : 'success'}>
                  {released && isRobotGPilot
                    ? 'Siap / Terjadwal'
                    : released
                      ? 'Released'
                      : plan.status === 'draft'
                        ? 'Draft'
                        : plan.status === 'approved'
                          ? 'Disetujui'
                          : 'Dibatalkan'}
                </Badge>
              </span>
            </>
          )
        }
        actions={(isAdmin || isLeader) && plan && (
          <div className="weekly-plan-preview-actions">
            {isAdmin && plan.status === 'draft' && (
              <Button
                variant="primary"
                leftIcon={<Calculator size={15} />}
                loading={calculating}
                onClick={() => void handleCalculate()}
              >
                Hitung (Preview)
              </Button>
            )}
            {isAdmin && operationsEnabled && plan.status === 'approved' && canEditCurrentPlan && (
              <Button
                variant="secondary"
                leftIcon={<Edit size={15} />}
                onClick={() => navigate(`/production/weekly-plan/edit/${plan.id}`)}
              >
                Edit Jadwal
              </Button>
            )}
            {canCancelPartial && (
              <Button
                variant="danger"
                leftIcon={<Ban size={15} />}
                onClick={() => setCancelItemsOpen(true)}
              >
                Batalkan Sebagian Antrean
              </Button>
            )}
          </div>
        )}
      />

      {scheduleStatus && (
        <Callout tone={scheduleStatus.tone} role="status" title={scheduleStatus.title}>
          {scheduleStatus.message}
        </Callout>
      )}
      {error && <Callout tone="danger" title="Gagal">{error}</Callout>}
      {notice && <Callout tone="info" title="Info">{notice}</Callout>}
      {loading && !plan && <Callout tone="info">Memuat data rencana…</Callout>}

      {result && !released && readiness && !readiness.productionReady && (
        <Callout tone="warning" role="status" title="Prasyarat produksi perlu ditinjau">
          <div className="cell-stack">
            {readiness.masterDataIssues.map((issue) => <span className="cell-sub" key={issue}>{issue}</span>)}
            {readiness.masterDataMissing && readiness.masterDataIssues.length === 0
              && <span className="cell-sub">Master Data produksi belum lengkap untuk sebagian part.</span>}
            {readiness.masterDataMissing && (
              <span className="cell-sub">
                Periksa{' '}
                {readiness.cycleTimeMissing && <Link to="/master/cycle-time">Cycle Time</Link>}
                {readiness.cycleTimeMissing && readiness.packagingMissing && ' dan '}
                {readiness.packagingMissing && <Link to="/master/stock-policy">Packaging &amp; Policy</Link>}
                {!readiness.cycleTimeMissing && !readiness.packagingMissing && (
                  <>
                    <Link to="/master/cycle-time">Cycle Time</Link> dan{' '}
                    <Link to="/master/stock-policy">Packaging &amp; Policy</Link>
                  </>
                )}
                .
              </span>
            )}
            {readiness.shiftNeedsReview && (
              <>
                {readiness.shiftIssues.map((issue) => <span className="cell-sub" key={issue}>{issue}</span>)}
                <span className="cell-sub">Periksa <Link to="/master/shifts">Master Data Shift</Link>.</span>
              </>
            )}
            {readiness.calendarNeedsReview && (
              <>
                {readiness.calendarIssues.map((issue) => <span className="cell-sub" key={issue}>{issue}</span>)}
                <span className="cell-sub">
                  Periksa <Link to="/settings/production-calendar">Kalender Produksi</Link>.
                </span>
              </>
            )}
            {readiness.otherIssues && (
              <span className="cell-sub">Prasyarat kalkulasi lain perlu ditinjau oleh Admin.</span>
            )}
          </div>
        </Callout>
      )}
      {result && !released && readiness?.productionReady && (
        <Callout tone="success" title="Prasyarat produksi terpenuhi">
          Cycle Time, packaging, kapasitas shift, dan kalender lolos pemeriksaan kalkulasi.
        </Callout>
      )}
      {result && !released && result.weeklySummary.daysWithOverload > 0 && (
        <Callout tone="danger" title="Overload terdeteksi">
          <AlertTriangle size={13} /> {result.weeklySummary.daysWithOverload} hari melebihi kapasitas
          ({formatMinutesAsHours(totals?.overloadMinutes ?? 0)} jam kelebihan).
          {totals && totals.backlogPcs > 0 && (
            <> Backlog total {formatNumber(totals.backlogPcs)} pcs.</>
          )}
        </Callout>
      )}

      {plan && (
        <div className="weekly-plan-overview">
          <StatCard label="Total Demand (pcs)" value={formatNumber(activePlanLines.reduce((sum, line) => sum + activeWeeklyPlanLineDemand(line), 0))} icon={ClipboardList} tone="orange" />
          <StatCard label="Jumlah Line" value={formatNumber(new Set(activePlanLines.map((line) => line.line)).size)} icon={Layers} tone="sky" />
          <StatCard label="Jumlah PN" value={formatNumber(new Set(activePlanLines.map((line) => line.partNumber)).size)} icon={Activity} tone="purple" />
        </div>
      )}
      <Tabs
        items={detailTabs}
        value={visibleTab}
        onChange={setActiveTab}
        ariaLabel="Tab detail rencana"
        idPrefix="weekly-plan-detail"
        manualActivation
      />

      <div
        className="weekly-plan-detail-panel"
        id="weekly-plan-detail-panel"
        role="tabpanel"
        aria-labelledby={`weekly-plan-detail-tab-${visibleTab}`}
        tabIndex={0}
      >
      {visibleTab === 'collect' && plan && (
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
                      {activeWeeklyPlanDays(line.days).find((day) => day.collectDate.slice(0, 10) === date)?.customerCollectQty ?? '—'}
                    </td>)}
                    <td className="num mono strong">{formatNumber(activeWeeklyPlanLineDemand(line))}</td>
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

      {visibleTab === 'ringkasan' && (
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && !released && (
            <Callout tone="info" title="Belum dihitung">
              Klik <strong>Hitung (Preview)</strong> untuk melihat alokasi produksi. Kalkulasi
              preview tidak menulis ke database.
            </Callout>
          )}
          {released && plan && !hasSavedAllocation && (
            <Callout tone="warning" role="status" title="Alokasi terbit belum tersedia">
              Jadwal sudah diterbitkan, tetapi snapshot alokasi tidak tersedia. Hubungi Admin.
            </Callout>
          )}
          {released && hasSavedAllocation && plan && (() => {
            const savedTotals = savedPlanTotals(savedDayRows(plan.lines))
            return (
              <>
                <div className="stat-grid">
                  <StatCard label="Hari tersimpan" value={formatNumber(savedTotals.savedDayCount)} icon={Calendar} tone="orange" />
                  <StatCard label="Planned tersimpan (pcs)" value={formatNumber(savedTotals.plannedPcs)} icon={Activity} tone="sky" />
                  {savedTotals.backlogPcs > 0 && (
                    <StatCard label="Backlog tersimpan (pcs)" value={formatNumber(savedTotals.backlogPcs)} icon={PackageX} tone="red" />
                  )}
                </div>
                <WeeklyPlanShiftCards
                  view={buildWeeklyShiftView(activePlanLines, null)}
                  showEligibleOperators={isAdmin}
                  eligibleOperators={eligibleOperators}
                  eligibleOperatorsLoading={eligibleOperatorsLoading}
                  eligibleOperatorsError={eligibleOperatorsError}
                  progress={progress ?? undefined}
                  onLoadEligibleOperators={() => void loadEligibleOperators()}
                />
              </>
            )
          })()}
          {result && !released && totals && (
            <>
              <div className="stat-grid">
                <StatCard label="Total Demand (pcs)" value={formatNumber(totals.demandPcs)} icon={ClipboardList} tone="orange" />
                <StatCard label="Teralokasi (pcs)" value={formatNumber(totals.allocatedPcs)} icon={Activity} tone="sky" />
                {totals.backlogPcs > 0 && (
                  <StatCard label="Backlog (pcs)" value={formatNumber(totals.backlogPcs)} icon={PackageX} tone="red" />
                )}
                <StatCard label="Shift 1 (pcs)" value={formatNumber(totals.s1Pcs)} icon={Clock} tone="orange" />
                <StatCard label="Shift 2 (pcs)" value={formatNumber(totals.s2Pcs)} icon={Clock} tone="purple" />
                <StatCard label="Full boxes" value={formatNumber(result.dailyAllocations.reduce((sum, day) => sum + day.lines.reduce((lineSum, line) => lineSum + line.fullKanbanCount, 0), 0))} icon={Layers} tone="sky" />
                <StatCard label="Overtime (jam)" value={formatMinutesAsHours(totals.overtimeMinutes)} icon={Clock} tone={totals.overtimeMinutes > 0 ? 'red' : 'green'} />
                <StatCard label="Spare (jam)" value={formatMinutesAsHours(totals.spareMinutes)} icon={Clock} tone="green" />
                <StatCard label="Overload (jam)" value={formatMinutesAsHours(totals.overloadMinutes)} icon={AlertTriangle} tone={totals.overloadMinutes > 0 ? 'red' : 'green'} />
              </div>
              {roundingRows.length > 0 && (
                <div className="weekly-plan-rounding" aria-labelledby="weekly-plan-rounding-heading">
                  <h3 id="weekly-plan-rounding-heading">Selisih pembulatan per PN/tanggal</h3>
                  <p className="cell-sub">Target box mengikuti Qty Collect dan packaging. Selisih ini hanya penyesuaian target per kemasan.</p>
                  <div
                    className="table-wrap"
                    role="region"
                    aria-label="Target dan selisih pembulatan per PN dan tanggal"
                    tabIndex={0}
                  >
                    <table className="data-table table-compact">
                      <caption>Selisih pembulatan Qty Collect</caption>
                      <thead>
                        <tr>
                          <th scope="col">Tanggal collect</th>
                          <th scope="col">Part Number</th>
                          <th scope="col" className="num">Qty Collect (pcs)</th>
                          <th scope="col" className="num">Target box (pcs)</th>
                          <th scope="col" className="num">Selisih pembulatan (pcs)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {roundingRows.map((row) => (
                          <tr key={row.key}>
                            <td>{formatDateIndo(row.collectDate)}</td>
                            <th scope="row" className="mono">{row.partNumber}</th>
                            <td className="num">{formatNumber(row.customerCollectQty)}</td>
                            <td className="num">{row.roundedTargetPcs === null ? '—' : formatNumber(row.roundedTargetPcs)}</td>
                            <td className="num">{row.roundingPcs === null ? '—' : `+${formatNumber(row.roundingPcs)}`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {visibleTab === 'part' && plan && (
        <div className="weekly-plan-shift-content">
          {calculating && !result && (
            <Callout tone="info" title="Menghitung alokasi per shift">
              Kalkulasi preview sedang berjalan. Hasil belum tersimpan ke database.
            </Callout>
          )}
          {progress?.released && (
            <section className="card weekly-plan-progress-summary" aria-labelledby="weekly-plan-progress-heading">
              <div className="weekly-plan-section-head">
                <div>
                  <h2 id="weekly-plan-progress-heading">Progress Kanban Tercetak</h2>
                  <span className="cell-sub">
                    Basis: Kanban tercetak pada antrean rilis, bukan status produksi selesai atau stok.
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<RefreshCw size={14} />}
                  loading={progressLoading}
                  onClick={() => void loadProgress()}
                >
                  Muat ulang progress
                </Button>
              </div>
              <div className="stat-grid">
                <StatCard
                  label="Kanban tercetak"
                  value={`${formatNumber(progress.totals.printedUnits)} / ${formatNumber(progress.totals.plannedUnits)}`}
                  icon={CheckCircle}
                  tone="green"
                />
                <StatCard
                  label="Progress"
                  value={formatProgressPercent(progress.totals.percent)}
                  icon={Activity}
                  tone="sky"
                />
                <StatCard
                  label="Sisa belum tercetak"
                  value={formatNumber(progress.totals.remainingUnits)}
                  icon={Clock}
                  tone="orange"
                />
                <StatCard
                  label="Dibatalkan"
                  value={formatNumber(progress.totals.cancelledUnits)}
                  icon={PackageX}
                  tone="red"
                />
              </div>
              {progress.totals.cancelableUnits > 0 && (
                <span className="cell-sub">
                  {formatNumber(progress.totals.cancelableUnits)} Kanban sisa memenuhi syarat pembatalan sebagian.
                </span>
              )}
            </section>
          )}
          {(!calculating || result) && (
            <WeeklyPlanShiftCards
              view={buildWeeklyShiftView(activePlanLines, released ? null : result)}
              showEligibleOperators={isAdmin}
              eligibleOperators={eligibleOperators}
              eligibleOperatorsLoading={eligibleOperatorsLoading}
              eligibleOperatorsError={eligibleOperatorsError}
              progress={progress ?? undefined}
              onLoadEligibleOperators={() => { void loadEligibleOperators() }}
            />
          )}
          {result && totals && totals.backlogPcs > 0 && (
            <section className="card weekly-plan-unallocated">
              <div className="weekly-plan-section-head">
                <div>
                  <h2>Belum teralokasi</h2>
                </div>
                <strong>{formatNumber(totals.backlogPcs)} pcs</strong>
              </div>
              <Callout tone="info" title="Dampak pembulatan packaging">
                Unit yang tidak muat kapasitas menjadi backlog. Unit belum teralokasi tidak masuk
                antrean produksi. Hasil di bawah hanya preview.
              </Callout>
              <div className="table-wrap" role="region" tabIndex={0} aria-label="Unit belum teralokasi per tanggal dan part">
                <table className="data-table table-compact">
                  <thead>
                    <tr>
                      <th scope="col">Tanggal collect</th>
                      <th scope="col">Part Number</th>
                      <th scope="col">Production Line</th>
                      <th scope="col" className="num">Pcs</th>
                      <th scope="col" className="num">Kanban</th>
                      <th scope="col" className="num">Total jam</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unallocatedRows.map((row) => (
                      <tr key={`${row.collectDate}-${row.key}`}>
                        <td>{formatDateIndo(row.collectDate)}</td>
                        <th scope="row" className="mono">{row.partNumber}</th>
                        <td>{row.lineName ?? '—'}</td>
                        <td className="num">{formatNumber(row.pcs)}</td>
                        <td className="num">{formatNumber(row.unitCount)}</td>
                        <td className="num">{formatMinutesAsHours(row.totalMinutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {visibleTab === 'tersimpan' && (() => {
        const savedRows = plan ? savedDayRows(plan.lines) : []
        const savedDays = savedPlanDayTotals(savedRows)
        const savedTotals = savedPlanTotals(savedRows)
        const persistDisabled = !result || !isAdmin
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
                    Angka pada tab Ringkasan dan Alokasi per Shift adalah preview dan belum tersimpan
                    ke database. Tabel di bawah hanya berisi data yang
                    benar-benar tersimpan di database.
                  </Callout>
                )}

                {stage4OperationsEnabled && !isRobotGPilot && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    <Button
                      variant="primary"
                      leftIcon={<Save size={15} />}
                      loading={persisting}
                      disabled={persistDisabled}
                      title={!result ? 'Hitung preview sebelum menyimpan.' : !isAdmin ? 'Hanya Admin yang boleh menyimpan.' : undefined}
                      onClick={() => void handlePersist(false)}
                    >
                      Simpan hasil kalkulasi
                    </Button>
                    <Button
                      variant="secondary"
                      leftIcon={<RefreshCw size={15} />}
                      loading={persisting}
                      disabled={persistDisabled || savedRows.length === 0}
                      title={
                        !result
                          ? 'Hitung preview sebelum menimpa.'
                          : !isAdmin
                            ? 'Hanya Admin yang boleh menimpa.'
                            : savedRows.length === 0
                              ? 'Belum ada alokasi tersimpan untuk ditimpa.'
                              : undefined
                      }
                      onClick={() => void handlePersist(true)}
                    >
                      Timpa hasil tersimpan
                    </Button>
                  </div>
                )}
                {isRobotGPilot && plan.status === 'draft' && (
                  <Callout tone="info" title="Alokasi Robot G belum diterbitkan">
                    Simpan snapshot, persetujuan, dan item antrean dilakukan bersama melalui aksi penjadwalan final.
                  </Callout>
                )}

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

                    <div
                      className="table-wrap"
                      role="region"
                      aria-labelledby="saved-plan-daily-total-caption"
                      tabIndex={0}
                    >
                      <table className="data-table table-compact">
                        <caption id="saved-plan-daily-total-caption">Jam total tersimpan per tanggal</caption>
                        <thead>
                          <tr>
                            <th scope="col">Tanggal produksi</th>
                            <th scope="col">Tanggal collect</th>
                            <th scope="col" className="num">S1 (jam/hari)</th>
                            <th scope="col" className="num">S2 (jam/hari)</th>
                            <th scope="col" className="num">Overload (jam/hari)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {savedDays.map((day) => (
                            <tr key={day.collectDate}>
                              <td>{day.productionDate ? formatDateIndo(day.productionDate) : '—'}</td>
                              <td>{formatDateIndo(day.collectDate)}</td>
                              <td className="num">{day.s1TotalMinutes === null ? '—' : formatMinutesAsHours(day.s1TotalMinutes)}</td>
                              <td className="num">{day.s2TotalMinutes === null ? '—' : formatMinutesAsHours(day.s2TotalMinutes)}</td>
                              <td className="num">{day.overloadMinutes === null ? '—' : formatMinutesAsHours(day.overloadMinutes)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <span className="cell-sub">
                      Jam per PN berasal dari durasi snapshot. Rencana lama tanpa bukti durasi menampilkan —; backlog tetap terpisah.
                    </span>

                    <div className="table-wrap">
                      <table className="data-table table-compact">
                        <thead>
                          <tr>
                            <th>Part number</th>
                            <th>Tanggal produksi</th>
                            <th>Tanggal collect</th>
                            <th className="num">Planned (pcs)</th>
                            <th className="num">Target box (pcs)</th>
                            <th className="num">Selisih pembulatan (pcs)</th>
                            <th className="num">S1 (pcs tersimpan)</th>
                            <th className="num">S2 (pcs tersimpan)</th>
                            <th className="num">Unit parsial</th>
                            <th className="num">S1 (jam/PN)</th>
                            <th className="num">S2 (jam/PN)</th>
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
                              <td className="num">{row.roundedTargetPcs === null ? '—' : formatNumber(row.roundedTargetPcs)}</td>
                              <td className="num">
                                {row.roundingPcs === null
                                  ? '—'
                                  : `${row.roundingPcs > 0 ? '+' : ''}${formatNumber(row.roundingPcs)}`}
                              </td>
                              <td className="num">{row.s1Pcs === null ? '—' : formatNumber(row.s1Pcs)}</td>
                              <td className="num">{row.s2Pcs === null ? '—' : formatNumber(row.s2Pcs)}</td>
                              <td className="num">{row.partialUnits === null ? '—' : formatNumber(row.partialUnits)}</td>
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

      {visibleTab === 'persetujuan' && stage4OperationsEnabled && (
        <section className="card" style={{ display: 'grid', gap: 16 }}>
          {!result && (
            <Callout tone="info" title="Belum dihitung">
              Jalankan kalkulasi preview terlebih dahulu di tab Ringkasan Kalkulasi.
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
                        <Badge tone="danger">{statusLabel[detail.allocationStatus as AllocationStatus] ?? detail.allocationStatus}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {isAdmin && result && result.operationalReady && !isRobotGPilot && (
            <div style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
              <h4 style={{ margin: '0 0 8px' }}>Persetujuan Overload</h4>
              <div className="cell-stack">
                <label htmlFor="approvalReason" className="cell-sub">
                  Alasan persetujuan {hasOverload(result) ? '(wajib, minimal 10 karakter saat ada overload)' : '(opsional)'}
                </label>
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
                      ? 'Operasi produksi belum dibuka oleh Admin sistem.'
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
          {isAdmin && isRobotGPilot && plan?.status === 'draft' && result && (
            <Callout tone="info" title="Persetujuan digabung dengan penjadwalan">
              Untuk Assy Robot G, persetujuan dan penerbitan antrean terjadi bersama setelah Admin mengonfirmasi preview.
            </Callout>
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

      {visibleTab === 'rilis' && stage4OperationsEnabled && (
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
                <Callout tone="warning" title="Belum siap untuk rilis">
                  Prasyarat produksi belum terpenuhi. Lihat ringkasan di atas.
                </Callout>
              )}
              {result.operationalReady && plan?.status !== 'approved' && (
                <Callout tone="warning" title="Belum disetujui">
                  Rencana harus berstatus approved sebelum dapat dirilis ke antrean produksi.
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
                        <th>Alokasi shift (pcs)</th>
                        <th className="num">Rencana produksi (pcs)</th>
                        <th className="num">Backlog (pcs)</th>
                        <th className="num">Kanban (packaging per PN)</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.dailyAllocations.flatMap((alloc) =>
                        alloc.lines.map((line, idx) => {
                          const dayPlanned = line.plannedQtyPcs
                          const dayBacklog = line.backlogPcs
                          const qtyPerKanban = plan?.lines.find((pl) => pl.partNumber === line.partNumber)?.qtyPerKanban
                          const numKanbans = qtyPerKanban && qtyPerKanban > 0
                            ? Math.ceil(dayPlanned / qtyPerKanban)
                            : null
                          return (
                            <tr key={`${alloc.collectDate}-${line.lineId}-${idx}`}>
                              <td>{line.partNumber}</td>
                              <td>{formatDateIndo(alloc.collectDate)}</td>
                              <td>{alloc.productionDate ? formatDateIndo(alloc.productionDate) : '—'}</td>
                              <td>S1 {formatNumber(line.s1Pcs)} • S2 {formatNumber(line.s2Pcs)}</td>
                              <td className="num">{formatNumber(dayPlanned)}</td>
                              <td className="num">{formatNumber(dayBacklog)}</td>
                              <td className="num">{numKanbans === null ? '—' : formatNumber(numKanbans)}</td>
                              <td><Badge tone={statusTone[alloc.allocationStatus]}>{statusLabel[alloc.allocationStatus]}</Badge></td>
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
                <span className="cell-sub" style={{ color: 'var(--muted)' }}>
                  Backlog {formatNumber(releaseInfo.totalBacklog)} pcs tidak dirilis ke antrean.
                </span>
              </div>
              {isAdmin && isRobotGPilot && result.operationalReady && plan?.status === 'draft' && (
                <div style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                  <h4 style={{ margin: '0 0 8px' }}>Konfirmasi jadwal Assy Robot G</h4>
                  {hasOverload(result) && (
                    <div className="cell-stack">
                      <label htmlFor="approvalReason">Alasan persetujuan overload (wajib, minimal 10 karakter)</label>
                      <textarea
                        id="approvalReason"
                        className="input"
                        value={approvalReason}
                        onChange={(event) => setApprovalReason(event.target.value)}
                        rows={3}
                        maxLength={500}
                        disabled={scheduling || !STAGE4_PERSIST_ACTIVATED}
                      />
                    </div>
                  )}
                  <div className="cell-stack">
                    <label htmlFor="releaseReason">Alasan penjadwalan (wajib, minimal 5 karakter)</label>
                    <textarea
                      id="releaseReason"
                      className="input"
                      value={releaseReason}
                      onChange={(event) => setReleaseReason(event.target.value)}
                      rows={3}
                      maxLength={200}
                      disabled={scheduling || !STAGE4_PERSIST_ACTIVATED}
                    />
                  </div>
                  <Button
                    variant="primary"
                    leftIcon={<PlayCircle size={15} />}
                    loading={scheduling}
                    onClick={handleSchedule}
                    disabled={
                      !STAGE4_PERSIST_ACTIVATED ||
                      scheduling ||
                      !result.previewFingerprint ||
                      previewStale ||
                      releaseReason.trim().length < 5 ||
                      (hasOverload(result) && approvalReason.trim().length < 10)
                    }
                    title={!STAGE4_PERSIST_ACTIVATED
                      ? 'Penjadwalan belum dibuka.'
                      : undefined}
                  >
                    Simpan &amp; Jadwalkan ke Antrean Assy
                  </Button>
                </div>
              )}
              {isAdmin && result && result.operationalReady && plan?.status === 'approved' && (
                <div style={{ display: 'grid', gap: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                  <h4 style={{ margin: '0 0 8px' }}>Rilis Produksi ke Antrean</h4>
                  <div className="cell-stack">
                    <label htmlFor="releaseReason" className="cell-sub">
                      Alasan rilis (wajib, minimal 5 karakter)
                    </label>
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
                          ? 'Operasi produksi belum dibuka oleh Admin sistem.'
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
                  <strong>Item antrean dibuat:</strong> {releaseResult.createdQueueItems}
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
                                    {d.status === 'success'
                                      ? 'Berhasil'
                                      : d.status === 'no-release-needed'
                                        ? 'Tidak perlu dirilis'
                                        : 'Tertahan oleh overload'}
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

      {visibleTab === 'history' && plan && (
        <section className="card weekly-plan-panel">
          <h2>Riwayat rencana</h2>
          <dl className="weekly-plan-history">
            <div><dt>Dibuat</dt><dd>{formatDateIndo(plan.createdAt)} oleh {plan.createdByName}</dd></div>
            <div><dt>Perubahan terakhir</dt><dd>{formatDateIndo(plan.updatedAt)} • revisi {plan.revision}</dd></div>
            {plan.approvedAt && <div><dt>Disetujui</dt><dd>{formatDateIndo(plan.approvedAt)} oleh {plan.approvedByName ?? '—'}{plan.approvalReason ? ` • ${plan.approvalReason}` : ''}</dd></div>}
            {released && <div><dt>Dirilis</dt><dd>{activePlanLines.flatMap((line) => activeWeeklyPlanDays(line.days)).filter((day) => day.releasedAt).length} baris tanggal telah dirilis.</dd></div>}
            {plan.cancelledAt && <div><dt>Dibatalkan</dt><dd>{formatDateIndo(plan.cancelledAt)} oleh {plan.cancelledByName ?? '—'}{plan.cancelReason ? ` • ${plan.cancelReason}` : ''}</dd></div>}
          </dl>
          {isAdmin && (
            <div className="weekly-plan-history-events">
              <h3>Perubahan per revisi</h3>
              {historyLoading && <p>Memuat riwayat perubahan…</p>}
              {historyError && (
                <Callout tone="danger" role="alert" title="Riwayat gagal dimuat">
                  {historyError}{' '}
                  <Button size="sm" onClick={() => setHistoryRetry((retry) => retry + 1)}>Coba lagi</Button>
                </Callout>
              )}
              {!historyLoading && !historyError && history && history.items.length === 0 && (
                <p>Belum ada riwayat perubahan untuk rencana ini.</p>
              )}
              {!historyLoading && !historyError && history && history.items.length > 0 && (
                <ol className="weekly-plan-history-list">
                  {history.items.map((event) => (
                    <li key={event.id} className="weekly-plan-history-event">
                      <div className="weekly-plan-history-event__heading">
                        <strong>{historyActionLabels[event.action] ?? event.action}</strong>
                        <span>Revisi {event.revision}</span>
                      </div>
                      <p className="weekly-plan-history-event__meta">
                        <time dateTime={event.occurredAt}>{formatWeeklyPlanHistoryTime(event.occurredAt)}</time>
                        {' · '}{event.actorName || 'Pelaku tidak diketahui'}
                      </p>
                      {Object.keys(event.changes.summary).length > 0 && (
                        <p className="weekly-plan-history-event__summary">
                          {formatWeeklyPlanHistorySummary(event.changes.summary)}
                        </p>
                      )}
                      {event.changes.fields.length > 0 && (
                        <ul className="weekly-plan-history-event__changes">
                          {event.changes.fields.map((change, index) => (
                            <li key={`${change.field}-${index}`}>{formatWeeklyPlanHistoryChange(change)}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {history && history.total > history.take && (
                <nav className="weekly-plan-history-pagination" aria-label="Navigasi riwayat rencana">
                  <Button
                    size="sm"
                    disabled={historyPage <= 1 || historyLoading}
                    onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}
                  >
                    Sebelumnya
                  </Button>
                  <span aria-live="polite">Halaman {history.page} dari {Math.ceil(history.total / history.take)}</span>
                  <Button
                    size="sm"
                    disabled={historyPage >= Math.ceil(history.total / history.take) || historyLoading}
                    onClick={() => setHistoryPage((page) => page + 1)}
                  >
                    Berikutnya
                  </Button>
                </nav>
              )}
            </div>
          )}
        </section>
      )}
      </div>

      {plan?.status === 'cancelled' && (
        <Callout tone="danger" title="Rencana dibatalkan">
          Rencana ini dibatalkan{plan.cancelReason ? `: ${plan.cancelReason}` : ''} oleh {plan.cancelledByName ?? '—'} pada {plan.cancelledAt ? formatDateIndo(plan.cancelledAt) : '—'}. Kalkulasi tidak tersedia.
          <Layers size={12} /> <Activity size={12} />
        </Callout>
      )}
      {plan && progress?.released && (
        <CancelWeeklyPlanItemsDialog
          open={cancelItemsOpen}
          planId={plan.id}
          progress={progress}
          onClose={() => setCancelItemsOpen(false)}
          onCancelled={handleItemsCancelled}
        />
      )}
    </div>
  )
}
