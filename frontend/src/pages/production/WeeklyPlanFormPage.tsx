import { Calendar, CalendarDays, Loader2, PackageSearch, RefreshCw, Save, ShieldCheck, TriangleAlert, X, AlertCircle, Info } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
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

const categories: PartType[] = ['Assy']

interface FormLine {
  partNumber: string
  customerCollectQty: number
  part?: ProductionPartRecord
  masterDataStatus: 'OK' | 'MASTER_DATA_MISSING'
  masterDataIssues: string[]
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
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | PartType>('all')
  const [showPartPicker, setShowPartPicker] = useState(false)
  const [pickerLineIndex, setPickerLineIndex] = useState<number | null>(null)
  const [existingPlan, setExistingPlan] = useState<WeeklyProductionPlan | null>(null)

  const attemptKeys = useRef<Record<string, string>>({})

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

      const loadedLines: FormLine[] = plan.lines.map((line: WeeklyPlanLine) => {
        const part = allParts.find((p) => p.partNumber === line.partNumber)
        const masterData = lineMasterDataStatus(line.cycleTimeSeconds)
        return {
          partNumber: line.partNumber,
          customerCollectQty: line.customerCollectQty,
          part,
          masterDataStatus: masterData.status,
          masterDataIssues: masterData.issues,
          distributedDays: line.days.map((d: WeeklyPlanDay) => ({
            collectDate: d.collectDate,
            customerCollectQty: d.customerCollectQty,
            plannedKanban: d.plannedKanban,
            partialPcs: d.partialPcs,
            cumulativeQty: d.cumulativeQty,
          })),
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

  const recalc = useCallback(() => {
    if (!periodStart || !periodEnd) return
    try {
      const calendar = { workdays: [1, 2, 3, 4, 5, 6], holidays: [] }
      const dates = collectDatesInPeriod(calendar, periodStart, periodEnd)
      setCollectDates(dates)
      setWorkingDays(dates.length)

      setLines((prev) =>
        prev.map((line) => {
          if (!line.part) return line
          const qtyPerKanban = line.part.packaging ?? 1
          const distributed = distributeDays(line.customerCollectQty, dates, qtyPerKanban)
          return { ...line, distributedDays: distributed }
        })
      )
    } catch (e) {
      setCollectDates([])
      setWorkingDays(0)
    }
  }, [periodStart, periodEnd])

  useEffect(() => {
    recalc()
  }, [recalc])

  const handlePeriodChange = (field: 'periodStart' | 'periodEnd', value: string) => {
    if (field === 'periodStart') setPeriodStart(value)
    else setPeriodEnd(value)
  }

  const handleAddLine = () => {
    setPickerLineIndex(lines.length)
    setShowPartPicker(true)
  }

  const handleEditLine = (index: number) => {
    setPickerLineIndex(index)
    setShowPartPicker(true)
  }

  const handlePartSelect = (part: ProductionPartRecord) => {
    if (pickerLineIndex === null) return
    const masterData = lineMasterDataStatus(part.cycleTime)
    const qtyPerKanban = part.packaging ?? 1
    const distributed = distributeDays(0, collectDates, qtyPerKanban)

    setLines((prev) => {
      const next = [...prev]
      if (pickerLineIndex >= next.length) {
        next.push({
          partNumber: part.partNumber,
          customerCollectQty: 0,
          part,
          masterDataStatus: masterData.status,
          masterDataIssues: masterData.issues,
          distributedDays: distributed,
        })
      } else {
        next[pickerLineIndex] = {
          ...next[pickerLineIndex],
          partNumber: part.partNumber,
          part,
          masterDataStatus: masterData.status,
          masterDataIssues: masterData.issues,
          distributedDays: distributeDays(next[pickerLineIndex].customerCollectQty, collectDates, qtyPerKanban),
        }
      }
      return next
    })
    setShowPartPicker(false)
    setPickerLineIndex(null)
  }

  const handleQtyChange = (index: number, value: number) => {
    if (value < 0) return
    setLines((prev) => {
      const next = [...prev]
      const line = next[index]
      if (!line.part) return prev
      const qtyPerKanban = line.part.packaging ?? 1
      next[index] = {
        ...line,
        customerCollectQty: value,
        distributedDays: distributeDays(value, collectDates, qtyPerKanban),
      }
      return next
    })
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
  }, [allParts, lines, search, categoryFilter])

  const hasMissingMasterData = lines.some((l) => l.masterDataStatus === 'MASTER_DATA_MISSING')
  const hasInvalidDates = !periodStart || !periodEnd || collectDates.length === 0
  const hasLines = lines.length > 0
  const hasZeroQty = lines.some((l) => l.customerCollectQty <= 0)
  const canSave = hasLines && !hasInvalidDates && !hasZeroQty && !saving

  const handleSave = async () => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh menyimpan rencana.')
      return
    }
    if (!canSave) {
      setError('Periksa input: periode, minimal 1 part, qty > 0.')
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
        customerCollectQty: l.customerCollectQty,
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
      <PageHeader
        eyebrow="Production Control"
        title={isEdit ? 'Edit Weekly Plan' : 'Buat Weekly Plan'}
        subtitle="Rencana collect mingguan customer. Pilih part Robot G Assy aktif, masukkan total qty per minggu, sistem membagi ke hari kerja (sisa ke hari paling awal)."
        meta={
          <>
            <span className="page-meta__item">
              <CalendarDays size={12} /> {workingDays} hari kerja ({periodStart} – {periodEnd})
            </span>
            {hasMissingMasterData && (
              <Badge tone="warning" className="badge-with-icon">
                <AlertCircle size={12} /> {lines.filter((l) => l.masterDataStatus === 'MASTER_DATA_MISSING').length} PN missing cycle time
              </Badge>
            )}
          </>
        }
        actions={
          <>
            <Button variant="secondary" leftIcon={<RefreshCw size={15} />} onClick={handleCancel} disabled={saving}>
              Batal
            </Button>
            <Button variant="primary" leftIcon={<Save size={15} />} loading={saving} onClick={handleSave} disabled={!canSave}>
              {isEdit ? 'Simpan Perubahan' : 'Buat Rencana'}
            </Button>
          </>
        }
      />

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
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Part Number & Qty Collect</h3>
          <Button variant="secondary" leftIcon={<PackageSearch size={15} />} onClick={handleAddLine} disabled={saving || availableParts.length === 0}>
            Tambah Part
          </Button>
        </div>

        {availableParts.length === 0 && lines.length === 0 && (
          <Callout tone="info" title="Belum Ada Part Tersedia">
            Semua part Robot G Assy aktif sudah dipakai atau belum ada di Master Data.
          </Callout>
        )}

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ minWidth: 1000 }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th style={{ minWidth: 180 }}>Part Number</th>
                <th style={{ minWidth: 200 }}>Deskripsi</th>
                <th style={{ width: 100, textAlign: 'center' }}>Pack</th>
                <th style={{ width: 100, textAlign: 'center' }}>Cycle Time</th>
                <th style={{ width: 100, textAlign: 'center' }}>Master Data</th>
                <th style={{ width: 140, textAlign: 'right' }}>Qty Collect <span className="required">*</span></th>
                <th style={{ width: 80 }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                    Belum ada part. Klik <strong>Tambah Part</strong> untuk mulai.
                  </td>
                </tr>
              )}
              {lines.map((line, index) => (
                <tr key={`${line.partNumber}-${index}`}>
                  <td style={{ textAlign: 'center' }}>{index + 1}</td>
                  <td className="mono strong">{line.partNumber}</td>
                  <td>{line.part?.process ?? '-'}</td>
                  <td style={{ textAlign: 'center' }} className="mono">{line.part?.packaging ?? 1}</td>
                  <td style={{ textAlign: 'center' }} className="mono">
                    {line.part?.cycleTime ? `${line.part.cycleTime}s` : <span className="muted">—</span>}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <Badge tone={line.masterDataStatus === 'OK' ? 'success' : 'warning'}>
                      {line.masterDataStatus}
                    </Badge>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <input
                      type="number"
                      inputMode="numeric"
                      className="input mono"
                      style={{ width: 120 }}
                      value={line.customerCollectQty}
                      onChange={(e) => handleQtyChange(index, parseInt(e.target.value) || 0)}
                      min={1}
                      disabled={saving}
                      aria-label={`Qty collect untuk ${line.partNumber}`}
                    />
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <Button
                      variant="danger"
                      size="sm"
                      leftIcon={<X size={14} />}
                      onClick={() => handleRemoveLine(index)}
                      disabled={saving}
                      aria-label={`Hapus ${line.partNumber}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {lines.length > 0 && (
        <section className="card">
          <h3 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600 }}>Distribusi Harian (Preview)</h3>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ minWidth: 800 }}>
              <thead>
                <tr>
                  <th style={{ minWidth: 160 }}>Part Number</th>
                  <th style={{ minWidth: 120 }}>Total Qty</th>
                  <th style={{ minWidth: 100, textAlign: 'center' }}>Pack</th>
                  {collectDates.map((date) => (
                    <th key={date} style={{ minWidth: 90, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <div>{formatDate(date)}</div>
                      <div className="mono muted" style={{ fontSize: 10 }}>{date}</div>
                    </th>
                  ))}
                  <th style={{ width: 100, textAlign: 'right' }}>Total Kanban</th>
                  <th style={{ width: 80, textAlign: 'right' }}>Sisa Pcs</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={`${line.partNumber}-${index}-dist`}>
                    <td className="mono strong">{line.partNumber}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>{formatNumber(line.customerCollectQty)}</td>
                    <td style={{ textAlign: 'center' }} className="mono">{line.part?.packaging ?? 1}</td>
                    {collectDates.map((date, dayIndex) => {
                      const day = line.distributedDays[dayIndex]
                      if (!day) return <td key={date} style={{ textAlign: 'center' }} className="muted">—</td>
                      return (
                        <td key={date} style={{ textAlign: 'center' }} className="cell-stack">
                          <span className="cell-main mono strong">{day.plannedKanban}K / {day.customerCollectQty} pcs</span>
                          <span className="cell-sub mono muted">
                            {day.partialPcs > 0 && `+${day.partialPcs} sisa`}
                          </span>
                        </td>
                      )
                    })}
                    <td style={{ textAlign: 'right' }} className="mono strong">
                      {line.distributedDays.reduce((sum, d) => sum + d.plannedKanban, 0)}
                    </td>
                    <td style={{ textAlign: 'right' }} className="mono muted">
                      {line.distributedDays.reduce((sum, d) => sum + d.partialPcs, 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Callout tone="info" title="Catatan Distribusi">
            <div className="small">
              <Info size={14} style={{ display: 'inline', marginRight: 6, verticalAlign: 'middle' }} />
              Qty dibagi rata ke hari kerja. <strong>Sisa (remainder) dialokasikan ke hari paling awal</strong>, 1 pcs per hari.
              Total harian selalu sama dengan input. Kolom "Kanban" = floor(qty/pack), "Sisa Pcs" = qty % pack.
              Hari kerja dari <code>production-calendar</code> AppSetting (Mon–Sat, libur dikecualikan).
            </div>
          </Callout>
        </section>
      )}

      {showPartPicker && (
        <div className="modal-overlay" onClick={() => setShowPartPicker(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 700, maxHeight: '80vh' }}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 14 }}>{pickerLineIndex !== null && pickerLineIndex < lines.length ? 'Ganti Part' : 'Pilih Part'}</h3>
              <Button variant="danger" size="sm" leftIcon={<X size={14} />} onClick={() => setShowPartPicker(false)} />
            </div>
            <div className="modal-body" style={{ padding: 16, overflow: 'auto' }}>
              <div className="toolbar-group" style={{ marginBottom: 12 }}>
                <div style={{ flex: 1, maxWidth: 300 }}>
                  <SearchInput value={search} onChange={setSearch} placeholder="Cari PN atau deskripsi…" className="search-inline" />
                </div>
                <div className="select-wrap">
                  <select className="select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as 'all' | typeof categories[number])} style={{ width: 160 }}>
                    <option value="all">Semua kategori</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
              </div>
              {availableParts.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>Tidak ada part tersedia.</div>
              ) : (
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
                    {availableParts.map((part) => (
                      <tr key={part.partNumber}>
                        <td className="mono strong">{part.partNumber}</td>
                        <td>{part.process}</td>
                        <td style={{ textAlign: 'center' }} className="mono">{part.packaging ?? 1}</td>
                        <td style={{ textAlign: 'center' }} className="mono">{part.cycleTime ? `${part.cycleTime}s` : <span className="muted">—</span>}</td>
                        <td style={{ textAlign: 'center' }}>
                          <Badge tone={part.cycleTime ? 'success' : 'warning'}>{part.cycleTime ? 'OK' : 'MISSING'}</Badge>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <Button variant="primary" size="sm" onClick={() => handlePartSelect(part)}>Pilih</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}