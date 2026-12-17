import { CalendarDays, PackageSearch, Save, ShieldCheck, X, AlertCircle, Info } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { listParts, type ProductionPartRecord, type PartType } from '../../lib/masterApi'
import { createWeeklyPlan, updateWeeklyPlan, type WeeklyPlanCreateInput, type WeeklyProductionPlan } from '../../lib/weeklyPlanApi'
import type { WeeklyPlanLine, WeeklyPlanDay } from '../../types'
import { collectDatesInPeriod, distributeDays, lineMasterDataStatus, type DistributedDay } from '../../lib/weeklyPlanLib'
import { formatNumber, formatDateIndo, parseDateOnly } from '../../lib/utils'
import { getProductionCalendar, type ProductionCalendarSource } from '../../lib/settingsApi'
import {
  hasCompleteCollectValues,
  normalizeCollectInput,
  reconcileCollectDates,
  togglePageSelection,
  validateCollectPaste,
} from '../../lib/weeklyPlanGrid'

const categories: PartType[] = ['Assy']

interface FormLine {
  partNumber: string
  part?: ProductionPartRecord
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  masterDataIssues: string[]
  dayQuantities: Record<string, string>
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
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | PartType>('all')
  const [processFilter, setProcessFilter] = useState('all')
  const [pickerPage, setPickerPage] = useState(1)
  const [selectedPartNumbers, setSelectedPartNumbers] = useState<Set<string>>(new Set())
  const [showPartPicker, setShowPartPicker] = useState(false)
  const [existingPlan, setExistingPlan] = useState<WeeklyProductionPlan | null>(null)

  const attemptKeys = useRef<Record<string, string>>({})

  useEffect(() => {
    void getProductionCalendar()
      .then(setProductionCalendar)
      .catch((loadError) => setError(describeApiError(loadError, 'Gagal memuat kalender produksi.')))
  }, [])

  const loadParts = useCallback(async () => {
    try {
      const data = await listParts({ type: 'Assy', line: 'Robot G', status: 'active' })
      setAllParts(data)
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
        const masterData = lineMasterDataStatus(line.cycleTimeSeconds)
        return {
          partNumber: line.partNumber,
          part,
          masterDataStatus: masterData.status,
          masterDataIssues: masterData.issues,
          dayQuantities: Object.fromEntries(line.days.map((day: WeeklyPlanDay) => [
            day.collectDate.slice(0, 10),
            String(day.customerCollectQty),
          ])),
        }
      })
      setLines(loadedLines)
    } catch (loadError) {
      setError(describeApiError(loadError, 'Gagal memuat rencana yang akan diedit.'))
    } finally {
      setLoading(false)
    }
  }, [isEdit, id, allParts])

  useEffect(() => {
    void loadParts()
  }, [loadParts])

  useEffect(() => {
    if (isEdit && allParts.length > 0) {
      void loadExistingPlan()
    }
  }, [isEdit, allParts.length, loadExistingPlan])

  const handlePeriodChange = (field: 'periodStart' | 'periodEnd', value: string) => {
    const nextStart = field === 'periodStart' ? value : periodStart
    const nextEnd = field === 'periodEnd' ? value : periodEnd
    let nextDates: string[]
    try {
      nextDates = collectDatesInPeriod(productionCalendar, nextStart, nextEnd)
    } catch {
      nextDates = []
    }
    const reconciliation = lines.map((line) => reconcileCollectDates(
      collectDates,
      nextDates,
      line.dayQuantities,
    ))
    const removedDates = [...new Set(reconciliation.flatMap((result) => result.removedEnteredDates))]
    if (removedDates.length > 0 && !window.confirm(`Perubahan periode menghapus Qty Collect pada ${removedDates.join(', ')}. Lanjutkan?`)) {
      return
    }
    if (field === 'periodStart') setPeriodStart(value)
    else setPeriodEnd(value)
    setCollectDates(nextDates)
    setWorkingDays(nextDates.length)
    setLines((prev) => prev.map((line, index) => ({
      ...line,
      dayQuantities: reconciliation[index].values,
    })))
  }

  const handleAddLine = () => {
    setSelectedPartNumbers(new Set())
    setPickerPage(1)
    setShowPartPicker(true)
  }

  const addPart = (part: ProductionPartRecord) => {
    const masterData = lineMasterDataStatus(part.cycleTime)
    setLines((prev) => [...prev, {
      partNumber: part.partNumber,
      part,
      masterDataStatus: masterData.status,
      masterDataIssues: masterData.issues,
      dayQuantities: Object.fromEntries(collectDates.map((date) => [date, ''])),
    }])
  }

  const handleAddSelectedParts = () => {
    const used = new Set(lines.map((line) => line.partNumber))
    allParts.filter((part) => selectedPartNumbers.has(part.partNumber) && !used.has(part.partNumber))
      .forEach(addPart)
    setShowPartPicker(false)
    setSelectedPartNumbers(new Set())
  }

  const handleQtyChange = (index: number, date: string, value: string) => {
    if (value !== '' && !/^\d*$/.test(value)) return
    setLines((prev) => prev.map((line, lineIndex) => lineIndex === index
      ? { ...line, dayQuantities: { ...line.dayQuantities, [date]: value } }
      : line))
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>, row: number, column: number) => {
    const text = event.clipboardData.getData('text')
    if (!text.includes('\t') && !/[\r\n]/.test(text)) return
    event.preventDefault()
    try {
      const pasted = validateCollectPaste(text, row, column, lines.length, collectDates.length)
      setLines((prev) => {
        const next = [...prev]
        const updated = new Map<number, Record<string, string>>()
        for (const cell of pasted) {
          const dayQuantities = updated.get(cell.row) ?? { ...next[cell.row].dayQuantities }
          dayQuantities[collectDates[cell.column]] = cell.value
          updated.set(cell.row, dayQuantities)
        }
        for (const [rowIndex, dayQuantities] of updated) next[rowIndex] = { ...next[rowIndex], dayQuantities }
        return next
      })
      setError('')
    } catch (pasteError) {
      setError(pasteError instanceof Error ? pasteError.message : 'Paste tidak valid.')
    }
  }

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, row: number, column: number) => {
    const offsets: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }
    const offset = offsets[event.key]
    if (!offset) return
    const next = document.querySelector<HTMLInputElement>(
      `[data-collect-row="${row + offset[0]}"][data-collect-column="${column + offset[1]}"]`,
    )
    if (next) {
      event.preventDefault()
      next.focus()
    }
  }

  const handleRemoveLine = (index: number) => {
    setLines((prev) => prev.filter((_, i) => i !== index))
  }

  const availableParts = useMemo(() => {
    const used = new Set(lines.map((l) => l.partNumber))
    return allParts
      .filter((p) => !used.has(p.partNumber))
      .filter((p) => categoryFilter === 'all' || p.type === categoryFilter)
      .filter((p) => !search || p.partNumber.toLowerCase().includes(search.toLowerCase()) || p.process.toLowerCase().includes(search.toLowerCase()))
      .filter((p) => processFilter === 'all' || p.process === processFilter)
  }, [allParts, lines, search, categoryFilter, processFilter])

  const processes = useMemo(() => [...new Set(allParts.map((part) => part.process).filter(Boolean))].sort(), [allParts])
  const pageSize = 50
  const pickerPageCount = Math.max(1, Math.ceil(availableParts.length / pageSize))
  const pageParts = availableParts.slice((pickerPage - 1) * pageSize, pickerPage * pageSize)

  const hasMissingMasterData = lines.some((l) => l.masterDataStatus === 'MASTER_DATA_MISSING')
  const hasInvalidDates = !periodStart || !periodEnd || collectDates.length === 0
  const hasLines = lines.length > 0
  const allQuantitiesComplete = hasCompleteCollectValues(lines.map((line) => line.dayQuantities), collectDates)
  const hasPositiveDemand = lines.some((line) => collectDates.some((date) => Number(line.dayQuantities[date]) > 0))
  const planTotalQty = allQuantitiesComplete
    ? lines.reduce((sum, line) => sum + collectDates.reduce((lineSum, date) => lineSum + Number(line.dayQuantities[date]), 0), 0)
    : null
  const canSave = hasLines && !hasInvalidDates && allQuantitiesComplete && hasPositiveDemand && !saving

  const handleSave = async () => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh menyimpan rencana.')
      return
    }
    if (!canSave) {
      setError('Isi Qty Collect untuk setiap tanggal dan pastikan total rencana lebih dari 0.')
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
        days: collectDates.map((date) => ({
          collectDate: date,
          customerCollectQty: Number(l.dayQuantities[date]),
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
      setTimeout(() => navigate('/production/weekly-plan'), 1500)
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
    <div className="page">
      <FormDialog
        open
        onClose={handleCancel}
        titleId="weekly-plan-form-title"
        title={isEdit ? 'Edit Weekly Plan' : 'Buat Rencana Mingguan'}
          subtitle="Pilih part Robot G Assy aktif, masukkan Qty Collect untuk setiap tanggal, lalu simpan sebagai draft."
        badge={
          <span className="page-meta__item">
            <CalendarDays size={12} /> {workingDays} hari kerja
          </span>
        }
        className="form-dialog--wide"
      >
      <div className="form-actions" style={{ marginBottom: 16 }}>
        {hasMissingMasterData && (
          <Badge tone="warning" className="badge-with-icon">
            <AlertCircle size={12} /> {lines.filter((l) => l.masterDataStatus === 'MASTER_DATA_MISSING').length} PN missing cycle time
          </Badge>
        )}
      </div>
      {error && <Callout tone="danger" title="Gagal">{error}</Callout>}
      {notice && <Callout tone="success" title="Berhasil">{notice}</Callout>}

      {hasMissingMasterData && (
        <Callout tone="warning" title="Master Data Cycle Time Belum Lengkap">
          <div className="small">
            <AlertCircle size={14} style={{ display: 'inline', marginRight: 6, verticalAlign: 'middle' }} />
            Beberapa part terpilih memiliki <strong>cycleTime = null</strong>. Rencana tetap bisa disimpan sebagai draft,
            namun tidak bisa dilanjutkan ke tahap produksi (Stage 4) sebelum cycle time diisi di Master Data → Cycle Time & Capacity.
            Part terkait: <strong>{lines.filter((l) => l.masterDataStatus === 'MASTER_DATA_MISSING').map((l) => l.partNumber).join(', ')}</strong>.
          </div>
        </Callout>
      )}

      <section className="card" style={{ marginBottom: 16 }}>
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

      <section className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Qty Collect Harian</h3>
            <span className="form-hint">Isi setiap tanggal. Kosong berbeda dari 0.</span>
          </div>
          <Button variant="secondary" leftIcon={<PackageSearch size={15} />} onClick={handleAddLine} disabled={saving || availableParts.length === 0}>
            Tambah Part
          </Button>
        </div>
        <div
          className="weekly-plan-qty-grid"
          role="region"
          aria-label="Grid Qty Collect Harian"
          tabIndex={0}
        >
          <table className="data-table" style={{ minWidth: 760 + collectDates.length * 120 }}>
            <thead>
              <tr>
                <th scope="col">Part Number</th>
                <th scope="col">Process</th>
                <th scope="col">Pack</th>
                {collectDates.map((date) => (
                  <th scope="col" key={date} style={{ minWidth: 110, textAlign: 'center' }}>
                    <div>{formatDate(date)}</div>
                    <div className="mono muted" style={{ fontSize: 10 }}>{date}</div>
                  </th>
                ))}
                <th scope="col">Total Qty</th>
                <th scope="col">Master Data</th>
                <th scope="col"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr><td colSpan={collectDates.length + 5} style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                  Belum ada part. Klik <strong>Tambah Part</strong> untuk mulai.
                </td></tr>
              ) : lines.map((line, rowIndex) => {
                const complete = hasCompleteCollectValues([line.dayQuantities], collectDates)
                const total = complete ? collectDates.reduce((sum, date) => sum + Number(line.dayQuantities[date]), 0) : null
                return (
                  <tr key={line.partNumber}>
                    <th scope="row" className="mono strong">{line.partNumber}</th>
                    <td>{line.part?.process ?? '-'}</td>
                    <td className="mono">{line.part?.packaging ?? 1}</td>
                    {collectDates.map((date, columnIndex) => {
                      const quantity = line.dayQuantities[date] ?? ''
                      const qtyPerKanban = line.part?.packaging ?? 1
                      const qty = quantity !== '' && /^\d+$/.test(quantity) ? Number(quantity) : null
                      return (
                        <td key={date}>
                          <input
                            type="text"
                            inputMode="numeric"
                            className="input mono"
                            value={quantity}
                            onChange={(event) => handleQtyChange(rowIndex, date, event.target.value)}
                            onBlur={(event) => handleQtyChange(rowIndex, date, normalizeCollectInput(event.target.value))}
                            onPaste={(event) => handlePaste(event, rowIndex, columnIndex)}
                            onKeyDown={(event) => handleGridKeyDown(event, rowIndex, columnIndex)}
                            data-collect-row={rowIndex}
                            data-collect-column={columnIndex}
                            disabled={saving}
                            aria-label={`Qty Collect ${line.partNumber} ${date}`}
                          />
                          {qty !== null && (
                            <span className="form-hint">{Math.floor(qty / qtyPerKanban)}K / {qty % qtyPerKanban} pcs sisa</span>
                          )}
                        </td>
                      )
                    })}
                    <td className="mono">{total === null ? '—' : formatNumber(total)}</td>
                    <td><Badge tone={line.masterDataStatus === 'OK' ? 'success' : 'warning'}>{line.masterDataStatus}</Badge></td>
                    <td>
                      <Button variant="danger" size="sm" leftIcon={<X size={14} />} onClick={() => handleRemoveLine(rowIndex)} disabled={saving} aria-label={`Hapus ${line.partNumber}`} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!allQuantitiesComplete && lines.length > 0 && (
          <div className="form-hint" role="status">Lengkapi seluruh sel, termasuk 0 bila tidak ada Qty Collect.</div>
        )}
        {planTotalQty !== null && (
          <div className="form-hint" aria-live="polite">
            Total Qty Collect semua part: <strong>{formatNumber(planTotalQty)} pcs</strong>
          </div>
        )}
        {productionCalendar.source === 'default' && (
          <div className="form-hint"><Info size={14} /> Kalender belum dikonfigurasi Admin; preview memakai default.</div>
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
        subtitle="Cari, filter, lalu pilih satu atau beberapa part Robot G Assy aktif."
        className="form-dialog--wide"
      >
        <div className="toolbar-group" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1, maxWidth: 300 }}>
            <SearchInput value={search} onChange={(value) => { setSearch(value); setPickerPage(1) }} placeholder="Cari PN atau deskripsi..." className="search-inline" />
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
