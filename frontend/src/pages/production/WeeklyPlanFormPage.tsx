import { CalendarDays, PackageSearch, Save, ShieldCheck, X, AlertCircle, Info } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { FormDialog } from '../../components/ui/FormDialog'
import { PageHeader } from '../../components/ui/PageHeader'
import { SearchInput } from '../../components/ui/SearchInput'
import { useAuth } from '../../contexts/AuthContext'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError, describeApiError } from '../../lib/api'
import { listParts, listWorkAreas, type ProductionPartRecord, type PartType } from '../../lib/masterApi'
import { createWeeklyPlan, updateWeeklyPlan, type WeeklyPlanCreateInput, type WeeklyProductionPlan } from '../../lib/weeklyPlanApi'
import type { WeeklyPlanLine, WeeklyPlanDay } from '../../types'
import { collectDatesInPeriod, distributeDays, lineMasterDataStatus, type DistributedDay } from '../../lib/weeklyPlanLib'
import { formatNumber, formatDateIndo, parseDateOnly } from '../../lib/utils'
import { getProductionCalendar, type ProductionCalendarSource } from '../../lib/settingsApi'
import { togglePageSelection } from '../../lib/weeklyPlanGrid'

const categories: PartType[] = ['Assy']

interface FormLine {
  partNumber: string
  part?: ProductionPartRecord
  productionLine: string
  packaging: number | null
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  masterDataIssues: string[]
  weeklyTotalQty: string
  distributedDays: DistributedDay[]
}

function newOperationKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function WeeklyPlanFormPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEdit = !!id
  const isAdmin = user?.role === 'admin'

  const [allParts, setAllParts] = useState<ProductionPartRecord[]>([])
  const [lines, setLines] = useState<FormLine[]>([])
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [planNumber, setPlanNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [workingDays, setWorkingDays] = useState(0)
  const [collectDates, setCollectDates] = useState<string[]>([])
  const [productionCalendar, setProductionCalendar] = useState<ProductionCalendarSource>({
    workdays: [1, 2, 3, 4, 5],
    holidays: [],
    source: 'default',
  })
  const [distributionErrors, setDistributionErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | PartType>('all')
  const [processFilter, setProcessFilter] = useState('all')
  const [pickerLine, setPickerLine] = useState('all')
  const [pickerPage, setPickerPage] = useState(1)
  const [selectedPartNumbers, setSelectedPartNumbers] = useState<Set<string>>(new Set())
  const [showPartPicker, setShowPartPicker] = useState(false)
  const [existingPlan, setExistingPlan] = useState<WeeklyProductionPlan | null>(null)

  useEffect(() => {
    void getProductionCalendar()
      .then(setProductionCalendar)
      .catch((loadError) => setError(describeApiError(loadError, 'Gagal memuat kalender produksi.')))
  }, [])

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
    } catch (loadError) {
      setError(describeApiError(loadError, 'Gagal memuat daftar part.'))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadExistingPlan = useCallback(async () => {
    if (!isEdit || !id) return
    try {
      setLoading(true)
      const { getWeeklyPlan } = await import('../../lib/weeklyPlanApi')
      const plan = await getWeeklyPlan(id)
      setExistingPlan(plan)
      setPlanNumber(plan.planNumber)
      setPeriodStart(plan.periodStart.slice(0, 10))
      setPeriodEnd(plan.periodEnd.slice(0, 10))
      setNotes(plan.notes ?? '')
      const savedDates = [...new Set(plan.lines.flatMap((line) => line.days.map((day) => day.collectDate.slice(0, 10))))].sort()
      setCollectDates(savedDates)
      setWorkingDays(savedDates.length)

      const loadedLines: FormLine[] = plan.lines.map((line: WeeklyPlanLine) => {
        const part = allParts.find((p) => p.partNumber === line.partNumber)
        const totalQty = line.days.reduce((sum, day) => sum + day.customerCollectQty, 0)
        const distributed = distributeDays(totalQty, savedDates, line.qtyPerKanban)
        return {
          partNumber: line.partNumber,
          part,
          productionLine: line.line,
          packaging: line.qtyPerKanban,
          masterDataStatus: line.masterDataStatus,
          masterDataIssues: line.masterDataIssues ?? [],
          weeklyTotalQty: String(totalQty),
          distributedDays: distributed,
        }
      })
      setLines(loadedLines)
    } catch (loadError) {
      setError(describeApiError(loadError, 'Gagal memuat rencana yang akan diedit.'))
    } finally {
      setLoading(false)
    }
  }, [isEdit, id])

  useEffect(() => {
    void loadParts()
  }, [loadParts])

  useEffect(() => {
    if (isEdit) {
      void loadExistingPlan()
    }
  }, [isEdit, loadExistingPlan])

  const handlePeriodChange = (field: 'periodStart' | 'periodEnd', value: string) => {
    const nextStart = field === 'periodStart' ? value : periodStart
    const nextEnd = field === 'periodEnd' ? value : periodEnd
    let nextDates: string[]
    try {
      nextDates = collectDatesInPeriod(productionCalendar, nextStart, nextEnd)
    } catch {
      nextDates = []
    }
    if (field === 'periodStart') setPeriodStart(value)
    else setPeriodEnd(value)
    setCollectDates(nextDates)
    setWorkingDays(nextDates.length)
    setLines((prev) => prev.map((line) => {
      const total = Number(line.weeklyTotalQty) || 0
      const distributed = total > 0 && nextDates.length > 0 && line.packaging
        ? distributeDays(total, nextDates, line.packaging)
        : []
      return {
        ...line,
        distributedDays: distributed,
      }
    }))
    validateDistribution()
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
    setLines((prev) => [...prev, {
      partNumber: part.partNumber,
      part,
      productionLine: part.line,
      packaging: part.packaging,
      masterDataStatus: masterData.status,
      masterDataIssues: masterData.issues,
      weeklyTotalQty: '',
      distributedDays: distributed,
    }])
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
    setLines((prev) => prev.map((line, lineIndex) => lineIndex === index
      ? {
          ...line,
          weeklyTotalQty: value,
          distributedDays: collectDates.length > 0 && line.packaging && value !== ''
            ? distributeDays(Number(value), collectDates, line.packaging)
            : [],
        }
      : line))
    validateDistribution()
  }

  const validateDistribution = useCallback(() => {
    const errors: Record<string, string> = {}
    lines.forEach((line) => {
      const total = Number(line.weeklyTotalQty) || 0
      if (total > 0 && collectDates.length > 0 && line.packaging) {
        const remainder = total % collectDates.length
        if (remainder !== 0) {
          errors[line.partNumber] = `Total ${total} tidak habis dibagi ${collectDates.length} hari kerja (sisa ${remainder}). Sesuaikan total atau hari kerja.`
        }
      }
    })
    setDistributionErrors(errors)
  }, [lines, collectDates])

  const handleRemoveLine = (index: number) => {
    setLines((prev) => prev.filter((_, i) => i !== index))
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
  const hasInvalidDates = !periodStart || !periodEnd || collectDates.length === 0
  const hasLines = lines.length > 0
  const allWeeklyQtyComplete = lines.every((line) => line.weeklyTotalQty !== '' && /^\d+$/.test(line.weeklyTotalQty))
  const hasPositiveDemand = lines.some((line) => Number(line.weeklyTotalQty) > 0)
  const planTotalQty = allWeeklyQtyComplete
    ? lines.reduce((sum, line) => sum + Number(line.weeklyTotalQty), 0)
    : null
  const hasDistributionErrors = Object.keys(distributionErrors).length > 0
  const canSave = hasLines && !hasInvalidDates && allWeeklyQtyComplete && hasPositiveDemand && !hasDistributionErrors && !saving

  const handleSave = async () => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh menyimpan rencana.')
      return
    }
    if (!canSave) {
      if (hasDistributionErrors) {
        setError('Ada error distribusi: ' + Object.values(distributionErrors).join('; '))
      } else {
        setError('Isi Total Order Mingguan untuk setiap PN dan pastikan total rencana lebih dari 0.')
      }
      return
    }

    setSaving(true)
    setError('')
    setNotice('')

    const input: WeeklyPlanCreateInput = {
      planNumber: planNumber.trim() || undefined,
      periodStart,
      periodEnd,
      notes: notes.trim() || null,
      lines: lines.map((l) => ({
        partNumber: l.partNumber,
        days: collectDates.map((date, index) => ({
          collectDate: date,
          customerCollectQty: l.distributedDays[index]?.customerCollectQty ?? 0,
        })),
      })),
    }

    try {
      let result: WeeklyProductionPlan
      if (isEdit && id) {
        result = await updateWeeklyPlan(id, input)
        setNotice(`Rencana ${result.planNumber} berhasil diperbarui (rev ${result.revision}).`)
      } else {
        result = await createWeeklyPlan(input)
        setNotice(`Rencana ${result.planNumber} berhasil dibuat.`)
      }
      navigate(`/production/weekly-plan/${result.id}`)
    } catch (saveError) {
      if (saveError instanceof ApiError && saveError.status === 409) {
        setError('Nomor rencana sudah ada. Isi nomor custom atau kosongkan untuk generate otomatis.')
      } else {
        setError(describeApiError(saveError, 'Gagal menyimpan rencana.'))
      }
    } finally {
      setSaving(false)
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

  if (loading && !existingPlan) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Production Control"
          title={isEdit ? 'Edit Weekly Plan' : 'Buat Weekly Plan'}
          subtitle="Memuat data master part…"
        />
        <Callout tone="info">Memuat data master part…</Callout>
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
        subtitle="Isi Total Order Mingguan untuk setiap PN. Distribusi otomatis rata ke hari kerja."
        badge={
          <span className="page-meta__item">
            <CalendarDays size={12} /> {workingDays} hari kerja
          </span>
        }
        className="form-dialog--wide"
      >
      {error && <Callout tone="danger" title="Gagal">{error}</Callout>}
      {notice && <Callout tone="success" title="Berhasil">{notice}</Callout>}

      {hasMissingMasterData && (
        <Callout tone="warning" title="Cycle Time belum lengkap">
          <AlertCircle size={14} /> {lines.filter((l) => l.masterDataStatus === 'MASTER_DATA_MISSING').length} PN perlu Cycle Time sebelum Stage 4. Draft tetap dapat disimpan.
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
            <span className="form-hint">{lines.length} PN • {lineOptions.length} line • {collectDates.length} hari kerja. Distribusi otomatis rata ke setiap hari kerja.</span>
          </div>
          <Button variant="secondary" leftIcon={<PackageSearch size={15} />} onClick={handleAddLine} disabled={saving || availableParts.length === 0}>
            Tambah Part
          </Button>
        </div>
        {hasDistributionErrors && (
          <Callout tone="warning" title="Validasi Distribusi">
            {Object.entries(distributionErrors).map(([pn, msg]) => (
              <div key={pn} className="cell-sub"><strong>{pn}:</strong> {msg}</div>
            ))}
          </Callout>
        )}
        {productionCalendar.source === 'default' && (
          <div className="form-hint"><Info size={14} /> Kalender belum dikonfigurasi Admin; preview memakai default Senin–Jumat.</div>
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
                <th scope="col">Kanban/hari</th>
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
                    <td className="mono">{line.packaging ?? 1}</td>
                    <td className="mono" style={{ textAlign: 'center' }}>{line.part?.cycleTime ? `${line.part.cycleTime}s` : <span className="muted">-</span>}</td>
                    <td>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="input mono"
                        style={{ minWidth: 140 }}
                        value={line.weeklyTotalQty}
                        onChange={(e) => handleWeeklyQtyChange(index, e.target.value)}
                        onBlur={(e) => handleWeeklyQtyChange(index, e.target.value === '' ? '' : String(Number(e.target.value)))}
                        disabled={saving}
                        aria-label={`Total Order Mingguan ${line.partNumber}`}
                        placeholder="Contoh: 1170"
                      />
                      {distributionErrors[line.partNumber] && (
                        <span className="helper-error" style={{ display: 'block', marginTop: 4 }}>{distributionErrors[line.partNumber]}</span>
                      )}
                    </td>
                    <td className="mono" style={{ textAlign: 'center' }}>
                      {line.packaging && line.weeklyTotalQty && collectDates.length > 0
                        ? Math.floor(Number(line.weeklyTotalQty) / collectDates.length / line.packaging) + 'K'
                        : '—'}
                    </td>
                    <td style={{ textAlign: 'center' }}><Badge tone={line.masterDataStatus === 'OK' ? 'success' : 'warning'}>{line.masterDataStatus}</Badge></td>
                    <td>
                      <Button variant="danger" size="sm" leftIcon={<X size={14} />} onClick={() => handleRemoveLine(index)} disabled={saving} aria-label={`Hapus ${line.partNumber}`} />
                    </td>
                  </tr>
                  {line.weeklyTotalQty && line.distributedDays.length > 0 && (
                    <tr>
                      <td colSpan={8} style={{ padding: '8px 16px', background: 'var(--inset-bg)' }}>
                        <div className="cell-sub" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                          <strong>Preview Distribusi ({collectDates.length} hari kerja):</strong>
                          {line.distributedDays.map((d, i) => (
                            <span key={d.collectDate} className="mono" style={{ fontSize: 11 }}>
                              {formatDate(d.collectDate)}: <strong>{d.customerCollectQty}</strong> pcs ({d.plannedKanban}K + {d.partialPcs} sisa)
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
        <div className="toolbar-group" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1, maxWidth: 300 }}>
            <SearchInput value={search} onChange={(value) => { setSearch(value); setPickerPage(1) }} placeholder="Cari PN atau deskripsi..." className="search-inline" />
          </div>
          <div className="select-wrap">
            <select className="select" value={pickerLine} onChange={(e) => { setPickerLine(e.target.value); setPickerPage(1) }} style={{ width: 180 }} aria-label="Filter Production Line">
              <option value="all">Semua Production Line</option>
              {pickerLines.map((line) => <option key={line} value={line}>{line}</option>)}
            </select>
          </div>
          <div className="select-wrap">
            <select className="select" value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value as 'all' | typeof categories[number]); setPickerPage(1) }} style={{ width: 160 }} aria-label="Filter kategori">
              <option value="all">Semua kategori</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div className="select-wrap">
            <select className="select" value={processFilter} onChange={(e) => { setProcessFilter(e.target.value); setPickerPage(1) }} style={{ width: 180 }} aria-label="Kelompok process">
              <option value="all">Semua process</option>
              {processes.map((process) => <option key={process} value={process}>{process}</option>)}
            </select>
          </div>
        </div>
        {availableParts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>Tidak ada part tersedia.</div>
        ) : (
          <div style={{ overflow: 'auto' }}>
            <table className="data-table" style={{ minWidth: 500 }}>
              <thead>
                <tr>
                  <th>Part Number</th>
                  <th>Deskripsi</th>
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
                      <Badge tone={part.cycleTime ? 'success' : 'warning'}>{part.cycleTime ? 'OK' : 'MISSING'}</Badge>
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
