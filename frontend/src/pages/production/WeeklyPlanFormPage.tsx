import { CalendarDays, PackageSearch, Save, ShieldCheck, X, AlertCircle, Info } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { FormDialog } from '../../components/ui/FormDialog'
import { PageHeader } from '../../components/ui/PageHeader'
import { SearchInput } from '../../components/ui/SearchInput'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError, describeApiError } from '../../lib/api'
import { listParts, listWorkAreas, type ProductionPartRecord, type PartType } from '../../lib/masterApi'
import {
  createWeeklyPlan,
  getWeeklyPlan,
  isWeeklyPlanRevisionConflict,
  updateWeeklyPlan,
  type WeeklyPlanCreateInput,
  type WeeklyPlanUpdateInput,
  type WeeklyProductionPlan,
} from '../../lib/weeklyPlanApi'
import type { WeeklyPlanDay } from '../../types'
import {
  collectDatesInPeriod,
  distributeDays,
  hasCompleteWeeklyTotals,
  hasWeeklyQuantityChanged,
  lineMasterDataStatus,
  reconcileWeeklyPlanLines,
  restoreLinesForPeriodRollback,
  runOnce,
  runRemoveLineAfterQtyLossConfirmation,
  runSaveAfterQtyLossConfirmation,
  toDailyPlanLines,
  type DistributedDay,
} from '../../lib/weeklyPlanLib'
import { formatNumber, formatDateIndo, parseDateOnly } from '../../lib/utils'
import { getProductionCalendar, type ProductionCalendarSource } from '../../lib/settingsApi'
import { togglePageSelection } from '../../lib/weeklyPlanGrid'
import { loadWeeklyPlanFormSnapshot, weeklyPlanFormReducer, type WeeklyPlanFormLine } from '../../lib/weeklyPlanFormState'

const categories: PartType[] = ['Assy']

function newOperationKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function WeeklyPlanFormPage() {
  const { user } = useAuth()
  const { confirm } = useConfirmation()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEdit = !!id
  const isAdmin = user?.role === 'admin'

  const [allParts, setAllParts] = useState<ProductionPartRecord[]>([])
  const [formState, dispatchForm] = useReducer(weeklyPlanFormReducer, {
    period: { start: '', end: '', valid: false, collectDates: [], workingDays: 0 },
    lines: [],
    removedCollectQty: [],
  })
  const { lines, removedCollectQty } = formState
  const { start: periodStart, end: periodEnd, valid: periodValid, collectDates, workingDays } = formState.period
  const [planNumber, setPlanNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [productionCalendar, setProductionCalendar] = useState<ProductionCalendarSource>({
    workdays: [1, 2, 3, 4, 5],
    holidays: [],
    source: 'default',
  })
  const [loading, setLoading] = useState(true)
  const [partsReady, setPartsReady] = useState(false)
  const [calendarReady, setCalendarReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [revisionConflict, setRevisionConflict] = useState(false)
  const [reloadFailed, setReloadFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | PartType>('all')
  const [processFilter, setProcessFilter] = useState('all')
  const [pickerLine, setPickerLine] = useState('all')
  const [pickerPage, setPickerPage] = useState(1)
  const [selectedPartNumbers, setSelectedPartNumbers] = useState<Set<string>>(new Set())
  const [showPartPicker, setShowPartPicker] = useState(false)
  const [loadedSnapshot, setLoadedSnapshot] = useState<Awaited<ReturnType<typeof loadWeeklyPlanFormSnapshot>> | null>(null)
  const periodRollbackRef = useRef<typeof formState.period | null>(null)
  const operationInFlightRef = useRef(false)
  const routeIdRef = useRef(id)
  routeIdRef.current = id
  const loadRequestRef = useRef(0)
  const partsRef = useRef(allParts)
  partsRef.current = allParts

  useEffect(() => {
    if (isEdit) return
    void getProductionCalendar()
      .then((calendar) => { setProductionCalendar(calendar); setCalendarReady(true) })
      .catch((loadError) => { setCalendarReady(false); setError(describeApiError(loadError, 'Gagal memuat kalender produksi. Muat ulang halaman.')) })
  }, [isEdit])

  const loadParts = useCallback(async () => {
    try {
      const [parts, workAreas] = await Promise.all([
        listParts({ type: 'Assy', status: 'active' }),
        listWorkAreas(),
      ])
      setAllParts(parts.filter((part) =>
        part.type === 'Assy'
        && part.status === 'active'
        && !part.placeholder
        && typeof part.packaging === 'number'
        && Number.isInteger(part.packaging)
        && part.packaging > 0
        && workAreas.some((area) =>
          area.line === part.line && area.type === part.type && area.process === part.process)))
      setPartsReady(true)
    } catch (loadError) {
      setPartsReady(false)
      setError(describeApiError(loadError, 'Gagal memuat daftar part.'))
      if (isEdit) setLoading(false)
    } finally {
      if (!isEdit) setLoading(false)
    }
  }, [isEdit])

  const loadExistingPlan = useCallback(async () => {
    if (!isEdit || !id) return
    const requestedId = id
    const request = ++loadRequestRef.current
    try {
      setLoading(true)
      const snapshot = await loadWeeklyPlanFormSnapshot(id, getWeeklyPlan, getProductionCalendar, partsRef.current)
      if (request !== loadRequestRef.current || requestedId !== routeIdRef.current) return
      setLoadedSnapshot(snapshot)
      setProductionCalendar(snapshot.calendar)
      setCalendarReady(true)
      setRevisionConflict(false)
      setReloadFailed(false)
      setError('')
      setPlanNumber(snapshot.plan.planNumber)
      setNotes(snapshot.plan.notes ?? '')
      periodRollbackRef.current = null
      dispatchForm({
        type: 'load',
        period: snapshot.form.period,
        lines: snapshot.form.lines,
      })
    } catch (loadError) {
      if (request === loadRequestRef.current && requestedId === routeIdRef.current) {
        setReloadFailed(true)
        setError(describeApiError(loadError, 'Gagal memuat rencana dan kalender. Coba muat ulang data terbaru.'))
      }
    } finally {
      if (request === loadRequestRef.current && requestedId === routeIdRef.current) setLoading(false)
    }
  }, [isEdit, id])

  useEffect(() => {
    void loadParts()
  }, [loadParts])

  useEffect(() => {
    if (isEdit && partsReady) {
      void loadExistingPlan()
    }
    return () => { loadRequestRef.current++ }
  }, [isEdit, partsReady, loadExistingPlan])

  const handlePeriodChange = (field: 'periodStart' | 'periodEnd', value: string) => {
    const nextStart = field === 'periodStart' ? value : periodStart
    const nextEnd = field === 'periodEnd' ? value : periodEnd
    if (periodRollbackRef.current === null && periodValid) {
      periodRollbackRef.current = formState.period
    }
    let nextDates: string[]
    try {
      nextDates = collectDatesInPeriod(productionCalendar, nextStart, nextEnd)
    } catch {
      nextDates = []
    }
    if (nextDates.length === 0) {
      dispatchForm({ type: 'draftPeriod', field: field === 'periodStart' ? 'start' : 'end', value })
      return
    }

    const reconciliation = reconcileWeeklyPlanLines(lines, removedCollectQty, nextDates)
    if (reconciliation.removedByPart.length === 0) periodRollbackRef.current = null
    dispatchForm({
      type: 'reconcile',
      period: { start: nextStart, end: nextEnd },
      dates: nextDates,
      lines: reconciliation.lines.map((line, index) => ({
        ...line,
        weeklyTotalQty: lines[index].weeklyTotalQty === ''
          ? ''
          : String(line.distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0)),
      })),
      removedCollectQty: reconciliation.removedByPart,
    })
  }

  const handleAddLine = () => {
    setSelectedPartNumbers(new Set())
    setPickerPage(1)
    setShowPartPicker(true)
  }

  const addPart = (part: ProductionPartRecord) => {
    const masterData = lineMasterDataStatus(part.cycleTime)
    const distributed = collectDates.length > 0 && part.packaging
      ? distributeDays(0, collectDates, part.packaging)
      : []
    dispatchForm({ type: 'add', line: {
      partNumber: part.partNumber,
      part,
      productionLine: part.line,
      packaging: part.packaging,
      masterDataStatus: masterData.status,
      masterDataIssues: masterData.issues,
      weeklyTotalQty: '',
      distributedDays: distributed,
    } })
  }

  const handleAddSelectedParts = () => {
    const used = new Set(lines.map((line) => line.partNumber))
    allParts.filter((part) => selectedPartNumbers.has(part.partNumber) && !used.has(part.partNumber))
      .forEach(addPart)
    setShowPartPicker(false)
    setSelectedPartNumbers(new Set())
  }

  const handleWeeklyQtyChange = (index: number, value: string) => {
    if (value !== '' && !/^\d*$/.test(value)) return
    dispatchForm({ type: 'quantity', index, value, dates: collectDates })
  }

  const handleWeeklyQtyDraftChange = (index: number, value: string) => {
    if (value !== '' && !/^\d*$/.test(value)) return
    dispatchForm({ type: 'editQuantity', index, value })
  }

  const handleRemoveLine = (partNumber: string) => {
    const line = lines.find((item) => item.partNumber === partNumber)
    if (!line) return
    void runOnce(operationInFlightRef, async () => {
      setSaving(true)
      if (!revisionConflict) setError('')
      try {
        await runRemoveLineAfterQtyLossConfirmation(
          line,
          removedCollectQty,
          (message) => confirm({
            title: 'Konfirmasi penghapusan PN',
            message,
            confirmLabel: 'Hapus PN',
            cancelLabel: 'Pertahankan PN',
            tone: 'danger',
          }),
          () => {
            dispatchForm({ type: 'remove', partNumber })
          },
          loadedSnapshot && loadedSnapshot.id === id
            ? loadedSnapshot.plan.lines.find((saved) => saved.partNumber === partNumber)?.days.map((day) => ({
                collectDate: day.collectDate.slice(0, 10),
                customerCollectQty: day.customerCollectQty,
              })) ?? []
            : [],
        )
      } catch (removeError) {
        setError(describeApiError(removeError, 'Gagal menghapus PN.'))
      } finally {
        setSaving(false)
      }
    })
  }

  const availableParts = useMemo(() => {
    const used = new Set(lines.map((l) => l.partNumber))
    return allParts
      .filter((p) => !used.has(p.partNumber))
      .filter((p) => categoryFilter === 'all' || p.type === categoryFilter)
      .filter((p) => pickerLine === 'all' || p.line === pickerLine)
      .filter((p) => !search || p.partNumber.toLowerCase().includes(search.toLowerCase()) || p.process.toLowerCase().includes(search.toLowerCase()))
      .filter((p) => processFilter === 'all' || p.process === processFilter)
  }, [allParts, lines, search, categoryFilter, processFilter, pickerLine])

  const processes = useMemo(() => [...new Set(allParts.map((part) => part.process).filter(Boolean))].sort(), [allParts])
  const pickerLines = useMemo(() => [...new Set(allParts.map((part) => part.line))].sort(), [allParts])
  const pageSize = 50
  const pickerPageCount = Math.max(1, Math.ceil(availableParts.length / pageSize))
  const pageParts = availableParts.slice((pickerPage - 1) * pageSize, pickerPage * pageSize)
  const lineOptions = useMemo(() => [...new Set(lines.map((line) => line.productionLine))].sort(), [lines])

  const hasMissingMasterData = lines.some((l) => l.masterDataStatus === 'MASTER_DATA_MISSING')
  const hasInvalidDates = !periodValid || !periodStart || !periodEnd || collectDates.length === 0
  const hasLines = lines.length > 0
  const allWeeklyQtyComplete = hasCompleteWeeklyTotals(lines)
  const hasPositiveDemand = lines.some((line) => Number(line.weeklyTotalQty) > 0)
  const planTotalQty = allWeeklyQtyComplete
    ? lines.reduce((sum, line) => sum + Number(line.weeklyTotalQty), 0)
    : null
  const hasMatchingTotals = lines.every((line) =>
    Number(line.weeklyTotalQty) === line.distributedDays.reduce((sum, day) => sum + day.customerCollectQty, 0))
  const canSave = hasLines && !hasInvalidDates && allWeeklyQtyComplete && hasMatchingTotals && hasPositiveDemand && !saving && !loading && partsReady && calendarReady && !revisionConflict && !reloadFailed && (!isEdit || loadedSnapshot?.id === id)

  const handleSave = () => runOnce(operationInFlightRef, async () => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh menyimpan rencana.')
      return
    }
    if (revisionConflict) {
      setError('Data telah diubah oleh pengguna lain. Muat ulang data terbaru sebelum menyimpan.')
      return
    }
    if (!canSave) {
      setError('Isi Total Order Mingguan untuk setiap PN dan pastikan total rencana lebih dari 0.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')

    try {
      const input: WeeklyPlanCreateInput = {
        planNumber: planNumber.trim() || undefined,
        periodStart,
        periodEnd,
        notes: notes.trim() || null,
        lines: toDailyPlanLines(lines, collectDates),
      }
      const saved = await runSaveAfterQtyLossConfirmation(
        removedCollectQty,
        (message) => confirm({
          title: 'Konfirmasi kehilangan Qty Collect',
          message: `Kuantitas berikut berada di luar periode baru dan akan dihapus dari rencana:\n${message}`,
          confirmLabel: 'Hapus dan simpan',
          cancelLabel: 'Batalkan perubahan periode',
          tone: 'danger',
        }),
        async () => {
          let result: WeeklyProductionPlan
          if (isEdit && id) {
            if (!loadedSnapshot || loadedSnapshot.id !== id) throw new Error('Rencana belum dimuat. Muat ulang data terbaru.')
            const updateInput: WeeklyPlanUpdateInput = { ...input, revision: loadedSnapshot.plan.revision }
            result = await updateWeeklyPlan(id, updateInput)
            setNotice(`Rencana ${result.planNumber} berhasil diperbarui (rev ${result.revision}).`)
          } else {
            result = await createWeeklyPlan(input)
            setNotice(`Rencana ${result.planNumber} berhasil dibuat.`)
          }
          periodRollbackRef.current = null
          navigate(`/production/weekly-plan/${result.id}`)
        },
      )
      if (!saved && periodRollbackRef.current) {
        const { start, end, collectDates: dates } = periodRollbackRef.current
        const restored = restoreLinesForPeriodRollback(lines, removedCollectQty, dates)
        dispatchForm({
          type: 'reconcile', period: { start, end }, dates,
          lines: restored.lines, removedCollectQty: restored.removedByPart,
        })
        periodRollbackRef.current = null
      }
    } catch (saveError) {
      if (isWeeklyPlanRevisionConflict(saveError)) {
        setRevisionConflict(true)
        setError('Data Weekly Plan telah diubah oleh pengguna lain. Muat ulang data terbaru sebelum melanjutkan; perubahan lokal tidak dikirim ulang.')
      } else if (saveError instanceof ApiError && saveError.status === 409) {
        setError('Nomor rencana sudah ada. Isi nomor custom atau kosongkan untuk generate otomatis.')
      } else {
        setError(describeApiError(saveError, 'Gagal menyimpan rencana.'))
      }
    } finally {
      setSaving(false)
    }
  })

  const handleReloadLatest = async () => {
    try {
      await runOnce(operationInFlightRef, async () => {
        if (!await confirm({
          title: 'Muat ulang data Weekly Plan?',
          message: 'Perubahan lokal yang belum disimpan akan diganti dengan data terbaru.',
          confirmLabel: 'Muat ulang',
          cancelLabel: 'Kembali ke form',
          tone: 'danger',
        })) return
        setSaving(true)
        try {
          await loadExistingPlan()
        } finally {
          setSaving(false)
        }
      })
    } catch (reloadError) {
      setError(describeApiError(reloadError, 'Gagal memuat ulang Weekly Plan.'))
    }
  }

  const handleCancel = () => {
    navigate('/production/weekly-plan')
  }

  const formatDate = (dateStr: string) => {
    const d = new Date(`${dateStr}T00:00:00.000Z`)
    return d.toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short' })
  }

  if (!isAdmin) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Production Control"
          title={isEdit ? 'Edit Weekly Plan' : 'Buat Weekly Plan'}
          subtitle="Halaman ini hanya dapat diakses oleh Admin."
          meta={<ShieldCheck size={12} />}
        />
        <Callout tone="danger" title="Akses Ditolak">
          Hanya peran Admin yang dapat membuat atau mengedit rencana produksi mingguan.
        </Callout>
      </div>
    )
  }

  if (isEdit && (loading || loadedSnapshot?.id !== id)) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Production Control"
          title={isEdit ? 'Edit Weekly Plan' : 'Buat Weekly Plan'}
          subtitle={loading ? 'Memuat rencana dan kalender…' : 'Rencana belum dapat dimuat.'}
        />
        <Callout tone={error ? 'danger' : 'info'}>
          {error || 'Memuat rencana dan kalender…'}
          {!loading && <Button variant="secondary" onClick={() => void (partsReady ? loadExistingPlan() : loadParts())}>Coba muat ulang</Button>}
        </Callout>
      </div>
    )
  }

  return (
    <div className="page weekly-plan-workspace">
      <FormDialog
        open
        onClose={handleCancel}
        titleId="weekly-plan-form-title"
        title={isEdit ? 'Edit Weekly Plan' : 'Buat Rencana Mingguan'}
        subtitle="Isi Qty Collect mingguan per PN. Pratinjau menunjukkan pembagian Qty Collect per hari; hasil produksi per shift tampil setelah kalkulasi."
        badge={
          <span className="page-meta__item">
            <CalendarDays size={12} /> {workingDays} hari kerja
          </span>
        }
        className="form-dialog--wide"
      >
      {(error || revisionConflict || reloadFailed) && (
        <Callout tone="danger" title={revisionConflict ? 'Rencana berubah' : 'Gagal'}>
          {error || 'Data telah berubah. Muat ulang data terbaru sebelum menyimpan.'}
          {isEdit && (
            <div style={{ marginTop: 8 }}>
              <Button variant="secondary" onClick={() => void handleReloadLatest()} disabled={saving || loading}>
                Muat ulang data terbaru
              </Button>
            </div>
          )}
          {!isEdit && !partsReady && <Button variant="secondary" onClick={() => void loadParts()} disabled={loading}>Coba muat ulang part</Button>}
          {!isEdit && !calendarReady && (
            <Button variant="secondary" onClick={() => void getProductionCalendar()
              .then((calendar) => { setProductionCalendar(calendar); setCalendarReady(true); setError('') })
              .catch((loadError) => setError(describeApiError(loadError, 'Gagal memuat kalender produksi.')))}>
              Coba muat ulang kalender
            </Button>
          )}
        </Callout>
      )}
      {notice && <Callout tone="success" title="Berhasil">{notice}</Callout>}

      {hasMissingMasterData && (
        <Callout tone="warning" title="Cycle Time belum lengkap">
          <AlertCircle size={14} /> {lines.filter((l) => l.masterDataStatus === 'MASTER_DATA_MISSING').length} PN perlu Cycle Time. Draft tetap dapat disimpan.
        </Callout>
      )}

      <section className="card weekly-plan-panel" style={{ marginBottom: 16 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600 }}>Periode & Identitas</h3>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <div className="form-field">
            <label htmlFor="planNumber" className="form-label">Nomor Rencana <span className="muted">(opsional)</span></label>
            <input
              id="planNumber"
              type="text"
              className="input mono"
              value={planNumber}
              onChange={(e) => setPlanNumber(e.target.value.toUpperCase())}
              placeholder="Kosongkan untuk auto-generate (WPP-YYMMDD-XXXX)"
              maxLength={60}
              disabled={saving}
            />
            <span className="form-hint">Format: WPP-YYMMDD-XXXX. Otomatis jika kosong.</span>
          </div>
          <div className="form-field">
            <label htmlFor="periodStart" className="form-label">Periode Mulai <span className="required">*</span></label>
            <input
              id="periodStart"
              type="date"
              className="input"
              value={periodStart}
              onChange={(e) => handlePeriodChange('periodStart', e.target.value)}
              disabled={saving}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="periodEnd" className="form-label">Periode Selesai <span className="required">*</span></label>
            <input
              id="periodEnd"
              type="date"
              className="input"
              value={periodEnd}
              onChange={(e) => handlePeriodChange('periodEnd', e.target.value)}
              disabled={saving}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="notes" className="form-label">Catatan</label>
            <textarea
              id="notes"
              className="input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Catatan tambahan untuk rencana ini…"
              disabled={saving}
            />
          </div>
        </div>
      </section>

      <section className="card weekly-plan-panel" style={{ marginBottom: 16 }}>
        <div className="weekly-plan-section-head">
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Total Order Mingguan per PN</h3>
            <span className="form-hint">{lines.length} PN • {lineOptions.length} line • {collectDates.length} hari kerja. Pratinjau di bawah hanya pembagian Qty Collect.</span>
          </div>
          <Button variant="secondary" leftIcon={<PackageSearch size={15} />} onClick={handleAddLine} disabled={saving || availableParts.length === 0}>
            Tambah Part
          </Button>
        </div>
        {removedCollectQty.length > 0 && (
          <Callout tone="warning" title="Qty Collect di tanggal yang dihapus">
            {removedCollectQty.flatMap((entry) => entry.days.map((day) => (
              <div key={`${entry.partNumber}:${day.collectDate}`} className="cell-sub">
                <strong>{entry.partNumber}:</strong> {formatDate(day.collectDate)} — {formatNumber(day.customerCollectQty)} pcs tidak dipindahkan ke tanggal lain.
              </div>
            )))}
          </Callout>
        )}
        {productionCalendar.source === 'default' && (
          <div className="form-hint">
            <Info size={14} /> Kalender memakai default Senin–Jumat. Periksa{' '}
            <Link to="/settings/production-calendar">Kalender Produksi</Link>.
          </div>
        )}
        <div className="table-wrap" style={{ maxBlockSize: '50vh', overflow: 'auto' }}>
          <table className="data-table table-compact" style={{ minWidth: 700 }}>
            <thead>
              <tr>
                <th scope="col">Part Number</th>
                <th scope="col">Production Line</th>
                <th scope="col">Pack</th>
                <th scope="col">Cycle Time</th>
                <th scope="col" style={{ minWidth: 140 }}>Total Order Mingguan (pcs)</th>
                <th scope="col">Qty Collect/hari (pcs)</th>
                <th scope="col">Master Data</th>
                <th scope="col"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                  Belum ada part. Klik <strong>Tambah Part</strong> untuk mulai.
                </td></tr>
              ) : lines.map((line, index) => (
                <Fragment key={line.partNumber}>
                  {(index === 0 || lines[index - 1].productionLine !== line.productionLine) && (
                    <tr className="weekly-plan-group">
                      <th scope="rowgroup" colSpan={8}>{line.productionLine}</th>
                    </tr>
                  )}
                  <tr key={line.partNumber}>
                    <th scope="row" className="mono strong">{line.partNumber}</th>
                    <td>{line.productionLine}</td>
                    <td className="mono">{line.packaging ?? '—'}</td>
                    <td className="mono" style={{ textAlign: 'center' }}>{line.part?.cycleTime ? `${line.part.cycleTime}s` : <span className="muted">-</span>}</td>
                    <td>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="input mono"
                        style={{ minWidth: 140 }}
                        value={line.weeklyTotalQty}
                        onChange={(e) => handleWeeklyQtyDraftChange(index, e.target.value)}
                        onBlur={(e) => {
                          const value = e.target.value === '' ? '' : String(Number(e.target.value))
                          const distributedTotal = String(line.distributedDays
                            .reduce((sum, day) => sum + day.customerCollectQty, 0))
                          if (hasWeeklyQuantityChanged(distributedTotal, value)) {
                            handleWeeklyQtyChange(index, value)
                          } else if (line.weeklyTotalQty !== value) {
                            dispatchForm({ type: 'normalize', index, value })
                          }
                        }}
                        disabled={saving}
                        aria-label={`Total Order Mingguan ${line.partNumber}`}
                        placeholder="Contoh: 1170"
                      />
                    </td>
                    <td className="mono" style={{ textAlign: 'center' }}>
                      {line.packaging && line.weeklyTotalQty && line.distributedDays.length > 0
                        ? line.distributedDays.map((day) => formatNumber(day.customerCollectQty)).join(' / ')
                        : '—'}
                    </td>
                    <td style={{ textAlign: 'center' }}><Badge tone={line.masterDataStatus === 'OK' ? 'success' : 'warning'}>Master data {line.masterDataStatus === 'OK' ? 'OK' : 'Kurang'}</Badge></td>
                    <td>
                      <Button variant="danger" size="sm" leftIcon={<X size={14} />} onClick={() => handleRemoveLine(line.partNumber)} disabled={saving} aria-label={`Hapus ${line.partNumber}`} />
                    </td>
                  </tr>
                  {line.weeklyTotalQty && line.distributedDays.length > 0 && (
                    <tr>
                      <td colSpan={8} style={{ padding: '8px 16px', background: 'var(--inset-bg)' }}>
                        <div className="cell-sub" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                          <strong>Pembagian Qty Collect per Hari ({collectDates.length} hari kerja):</strong>
                          {line.distributedDays.map((d, i) => (
                            <span key={d.collectDate} className="mono" style={{ fontSize: 11 }}>
                              {formatDate(d.collectDate)}: <strong>{formatNumber(d.customerCollectQty)}</strong> pcs
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {!allWeeklyQtyComplete && lines.length > 0 && (
          <div className="form-hint" role="status">Isi Total Order Mingguan untuk setiap PN.</div>
        )}
        {planTotalQty !== null && (
          <div className="form-hint" aria-live="polite">
            Total Order Mingguan semua part: <strong>{formatNumber(planTotalQty)} pcs</strong>
          </div>
        )}
      </section>

      <div className="form-actions">
        <Button variant="secondary" onClick={handleCancel} disabled={saving}>Batal</Button>
        <Button variant="primary" leftIcon={<Save size={15} />} loading={saving} onClick={handleSave} disabled={!canSave}>
          {isEdit ? 'Simpan Perubahan' : 'Buat Rencana'}
        </Button>
      </div>

      </FormDialog>
      <FormDialog
        open={showPartPicker}
        onClose={() => { setShowPartPicker(false); setSelectedPartNumbers(new Set()) }}
        titleId="weekly-plan-part-picker-title"
        title="Pilih Part"
         subtitle="Pilih Assy aktif dengan WorkArea dan packaging yang valid."
        className="form-dialog--wide"
      >
        <div className="weekly-plan-picker-toolbar">
          <div className="weekly-plan-picker-search">
            <SearchInput value={search} onChange={(value) => { setSearch(value); setPickerPage(1) }} placeholder="Cari PN atau proses" className="search-inline" />
          </div>
          <div className="select-wrap">
            <select className="select" value={pickerLine} onChange={(e) => { setPickerLine(e.target.value); setPickerPage(1) }} aria-label="Filter Production Line">
              <option value="all">Semua Production Line</option>
              {pickerLines.map((line) => <option key={line} value={line}>{line}</option>)}
            </select>
          </div>
          <div className="select-wrap">
            <select className="select" value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value as 'all' | typeof categories[number]); setPickerPage(1) }} aria-label="Filter kategori">
              <option value="all">Semua kategori</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div className="select-wrap">
            <select className="select" value={processFilter} onChange={(e) => { setProcessFilter(e.target.value); setPickerPage(1) }} aria-label="Filter proses">
              <option value="all">Semua proses</option>
              {processes.map((process) => <option key={process} value={process}>{process}</option>)}
            </select>
          </div>
        </div>
        {availableParts.length === 0 ? (
          <div role="status" style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>Tidak ada part tersedia.</div>
        ) : (
          <div className="table-wrap weekly-plan-picker-results" role="region" aria-label="Hasil pencarian part" tabIndex={0}>
            <table className="data-table" style={{ minWidth: 500 }}>
              <thead>
                <tr>
                  <th>Part Number</th>
                  <th>Proses</th>
                  <th style={{ textAlign: 'center' }}>Pack</th>
                  <th style={{ textAlign: 'center' }}>Cycle Time</th>
                  <th style={{ textAlign: 'center' }}>Master Data</th>
                  <th style={{ width: 60 }}></th>
                </tr>
              </thead>
              <tbody>
                {pageParts.map((part) => (
                  <tr key={part.partNumber}>
                    <td className="mono strong">
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedPartNumbers.has(part.partNumber)}
                          onChange={(event) => setSelectedPartNumbers((current) => togglePageSelection(current, [part.partNumber], event.target.checked))}
                          aria-label={`Pilih ${part.partNumber}`}
                        />
                        {' '}{part.partNumber}
                      </label>
                    </td>
                    <td>{part.process}</td>
                    <td style={{ textAlign: 'center' }} className="mono">{part.packaging ?? 1}</td>
                    <td style={{ textAlign: 'center' }} className="mono">{part.cycleTime ? `${part.cycleTime}s` : <span className="muted">-</span>}</td>
                    <td style={{ textAlign: 'center' }}>
                      <Badge tone={part.cycleTime ? 'success' : 'warning'}>Cycle Time {part.cycleTime ? 'OK' : 'Kurang'}</Badge>
                    </td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="form-actions" style={{ justifyContent: 'space-between', marginTop: 12 }}>
          <Button
            variant="secondary"
            onClick={() => setSelectedPartNumbers((current) => {
              const shouldSelect = !pageParts.every((part) => current.has(part.partNumber))
              return togglePageSelection(current, pageParts.map((part) => part.partNumber), shouldSelect)
            })}
            disabled={pageParts.length === 0}
          >
            {pageParts.every((part) => selectedPartNumbers.has(part.partNumber)) ? 'Batal pilih halaman' : 'Pilih semua di halaman'}
          </Button>
          <div className="toolbar-group">
            <Button variant="secondary" onClick={() => setPickerPage((page) => Math.max(1, page - 1))} disabled={pickerPage <= 1}>Sebelumnya</Button>
            <span aria-live="polite">Halaman {pickerPage} / {pickerPageCount} ({availableParts.length} part)</span>
            <Button variant="secondary" onClick={() => setPickerPage((page) => Math.min(pickerPageCount, page + 1))} disabled={pickerPage >= pickerPageCount}>Berikutnya</Button>
            <Button variant="primary" onClick={handleAddSelectedParts} disabled={selectedPartNumbers.size === 0}>
              Tambahkan {selectedPartNumbers.size} part
            </Button>
          </div>
        </div>
      </FormDialog>
    </div>
  )
}
