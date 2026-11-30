import { CalendarDays, ClipboardList, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { Field } from '../../components/ui/Field'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { describeApiError } from '../../lib/api'
import { listParts } from '../../lib/masterApi'
import {
  createCollectPlan,
  deleteCollectPlan,
  listCollectPlans,
  previewCollectPlan,
  updateCollectPlan,
  type ApiCollectPlan,
  type CollectPlanInput,
  type CollectPlanPreview,
} from '../../lib/productionApi'
import { formatNumber } from '../../lib/utils'

interface FormState {
  collectDate: string
  deliveryDate: string
  period: string
  collectShift: 1 | 2
  line: string
  partNumber: string
  planPcs: string
  note: string
}

const today = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${value('year')}-${value('month')}-${value('day')}`
}

export function CollectPlanPage() {
  const { activeLine } = useAuth()
  const { confirm } = useConfirmation()
  const [plans, setPlans] = useState<ApiCollectPlan[]>([])
  const [partNumbers, setPartNumbers] = useState<string[]>([])
  const [lines, setLines] = useState<string[]>([])
  const [form, setForm] = useState<FormState>(() => ({
    collectDate: today(),
    deliveryDate: '',
    period: '',
    collectShift: 1,
    line: activeLine === 'all' ? 'Robot G' : activeLine,
    partNumber: '',
    planPcs: '',
    note: '',
  }))
  const [preview, setPreview] = useState<CollectPlanPreview | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingPlan, setEditingPlan] = useState<ApiCollectPlan | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const hasScanHistory = Boolean(
    editingPlan &&
      (editingPlan.scannedPcs > 0 ||
        editingPlan.scannedKanban > 0 ||
        editingPlan.overPcs > 0 ||
        editingPlan.overKanban > 0),
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextPlans, parts] = await Promise.all([listCollectPlans(), listParts()])
      setPlans(nextPlans)
      setPartNumbers(Array.from(new Set(parts.map((part) => part.partNumber))).sort())
      setLines(Array.from(new Set(parts.map((part) => part.line))).sort())
    } catch (loadError) {
      setError(describeApiError(loadError, 'Rencana collect gagal dimuat.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const partNumber = form.partNumber.trim().toUpperCase()
    const planPcs = Number(form.planPcs)
    if (!partNumber || !Number.isInteger(planPcs) || planPcs <= 0) {
      setPreview(null)
      return
    }
    let active = true
    void previewCollectPlan({ partNumber, planPcs })
      .then((next) => {
        if (active) setPreview(next)
      })
      .catch(() => {
        if (active) setPreview(null)
      })
    return () => {
      active = false
    }
  }, [form.partNumber, form.planPcs])

  const resetForm = () => {
    setForm({
      collectDate: today(),
      deliveryDate: '',
      period: '',
      collectShift: 1,
      line: activeLine === 'all' ? 'Robot G' : activeLine,
      partNumber: '',
      planPcs: '',
      note: '',
    })
    setEditingId(null)
    setEditingPlan(null)
    setPreview(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const input: CollectPlanInput = {
      collectDate: form.collectDate,
      deliveryDate: form.deliveryDate || null,
      period: form.period ? Number(form.period) : null,
      collectShift: form.collectShift,
      line: form.line.trim(),
      partNumber: form.partNumber.trim().toUpperCase(),
      planPcs: Number(form.planPcs),
      note: form.note.trim() || null,
    }
    if (!input.collectDate || !input.partNumber || !Number.isInteger(input.planPcs) || input.planPcs <= 0) {
      setError('Lengkapi tanggal collect, part number, dan plan pcs.')
      return
    }
    if (hasScanHistory && editingPlan && editingPlan.partNumber !== input.partNumber) {
      setError('Plan dengan scan tidak dapat mengubah part number.')
      return
    }
    const qtyChanged = Boolean(
      editingPlan &&
        (editingPlan.partNumber !== input.partNumber || editingPlan.planPcs !== input.planPcs),
    )
    setSaving(true)
    setError('')
    setNotice('')
    try {
      if (editingId) {
        await updateCollectPlan(editingId, {
          ...input,
          ...(qtyChanged ? { recalculateKanban: true } : {}),
        })
        setNotice('Rencana collect diperbarui.')
      } else {
        await createCollectPlan(input)
        setNotice('Rencana collect disimpan.')
      }
      resetForm()
      setShowForm(false)
      await load()
    } catch (saveError) {
      setError(describeApiError(saveError, 'Rencana collect gagal disimpan.'))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (plan: ApiCollectPlan) => {
    setEditingId(plan.id)
    setEditingPlan(plan)
    setForm({
      collectDate: plan.collectDate.slice(0, 10),
      deliveryDate: plan.deliveryDate ? plan.deliveryDate.slice(0, 10) : '',
      period: plan.period ? String(plan.period) : '',
      collectShift: plan.collectShift === 2 ? 2 : 1,
      line: plan.line,
      partNumber: plan.partNumber,
      planPcs: String(plan.planPcs),
      note: plan.note ?? '',
    })
    setShowForm(true)
    setError('')
    setNotice('')
  }

  const handleStatus = async (plan: ApiCollectPlan, status: string) => {
    setError('')
    setNotice('')
    try {
      await updateCollectPlan(plan.id, { status })
      setNotice(`Rencana ${plan.partNumber} ditandai ${status}.`)
      await load()
    } catch (statusError) {
      setError(describeApiError(statusError, 'Status rencana gagal diubah.'))
    }
  }

  const handleDelete = async (plan: ApiCollectPlan) => {
    const confirmed = await confirm({
      title: 'Hapus rencana collect?',
      message: `${plan.partNumber} · ${plan.collectDate} · ${plan.line} akan dihapus permanen.`,
      confirmLabel: 'Hapus rencana',
      tone: 'danger',
    })
    if (!confirmed) return
    setError('')
    setNotice('')
    try {
      await deleteCollectPlan(plan.id)
      setNotice('Rencana collect dihapus.')
      await load()
    } catch (deleteError) {
      setError(describeApiError(deleteError, 'Rencana collect gagal dihapus.'))
    }
  }

  const columns: Column<ApiCollectPlan>[] = [
    {
      key: 'part',
      header: 'Tanggal / Part',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main mono">{plan.partNumber}</span>
          <span className="cell-sub">{plan.collectDate} · {plan.model}</span>
        </div>
      ),
    },
    {
      key: 'target',
      header: 'Collect',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main">{plan.line} · Shift {plan.collectShift}</span>
          <span className="cell-sub">{plan.period ? `Periode ${plan.period}` : 'Tanpa periode'}</span>
        </div>
      ),
    },
    {
      key: 'planPcs',
      header: 'Plan pcs',
      align: 'right',
      render: (plan) => <span className="mono">{formatNumber(plan.planPcs)}</span>,
    },
    {
      key: 'planKanban',
      header: 'Plan kanban',
      align: 'right',
      render: (plan) => (
        <span className="mono">{formatNumber(plan.planKanban)} · {formatNumber(plan.qtyPerKanbanAtPlan)}/kb</span>
      ),
    },
    {
      key: 'scanned',
      header: 'Scanned',
      align: 'right',
      render: (plan) => (
        <span className="mono">{formatNumber(plan.scannedPcs)} pcs · {formatNumber(plan.scannedKanban)} kb</span>
      ),
    },
    {
      key: 'remaining',
      header: 'Remaining',
      align: 'right',
      render: (plan) => (
        <span className="mono">{formatNumber(plan.remainingPcs)} pcs · {formatNumber(plan.remainingKanban)} kb</span>
      ),
    },
    {
      key: 'over',
      header: 'Over',
      align: 'right',
      render: (plan) =>
        plan.overPcs > 0 || plan.overKanban > 0 ? (
          <Badge tone="danger">+{formatNumber(plan.overPcs)} pcs · +{formatNumber(plan.overKanban)} kb</Badge>
        ) : (
          <span className="muted">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (plan) => (
        <div className="row row--wrap" style={{ gap: 4 }}>
          <StatusBadge status={plan.status} />
          {plan.planStatus && <Badge tone="neutral">{plan.planStatus}</Badge>}
          {!plan.planStatus && plan.status !== 'active' && <Badge tone="warning">non-active</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (plan) => (
        <div className="table-actions">
          <button type="button" className="btn-icon" aria-label={`Ubah ${plan.partNumber}`} onClick={() => startEdit(plan)}>
            <Pencil size={14} />
          </button>
          {plan.status === 'active' && (
            <Button variant="secondary" onClick={() => void handleStatus(plan, 'closed')}>Tutup</Button>
          )}
          {plan.status !== 'cancelled' && (
            <Button variant="secondary" onClick={() => void handleStatus(plan, 'cancelled')}>Batal</Button>
          )}
          {plan.status === 'cancelled' && (
            <Button variant="secondary" onClick={() => void handleStatus(plan, 'active')}>Buka</Button>
          )}
          <button type="button" className="btn-icon" aria-label={`Hapus ${plan.partNumber}`} onClick={() => void handleDelete(plan)}>
            <Trash2 size={14} />
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="page" aria-busy={loading}>
      <PageHeader
        eyebrow="Production Control · Admin"
        title="Rencana Collect Kanban"
        subtitle="Tetapkan target collect per tanggal, shift, line, dan part. Jumlah kanban dihitung server dari master qty; scan tanpa plan aktif tercatat unplanned."
        meta={
          <span className="page-meta__item"><CalendarDays size={12} /> {today()}</span>
        }
        actions={
          <Button
            variant="primary"
            leftIcon={showForm ? <RefreshCw size={15} /> : <Plus size={15} />}
            onClick={() => {
              if (showForm) resetForm()
              setShowForm((value) => !value)
            }}
          >
            {showForm ? 'Tutup form' : 'Tambah rencana'}
          </Button>
        }
      />

      {error && <Callout tone="danger" title="Aksi gagal">{error}</Callout>}
      {notice && <Callout tone="success">{notice}</Callout>}
      {loading && <Callout tone="info">Memuat rencana collect dari database…</Callout>}

      {showForm && (
        <section className="card settings-card">
          <div className="settings-card__head">
            <h3>{editingId ? 'Ubah rencana collect' : 'Rencana collect baru'}</h3>
            <p>Plan pcs diisi manual. Plan kanban dihitung backend dari master qty part terpilih.</p>
          </div>
          <form onSubmit={(event) => void handleSubmit(event)}>
            <div className="form-grid">
              <Field label="Tanggal collect" htmlFor="collect-plan-date">
                <input
                  id="collect-plan-date"
                  className="input"
                  type="date"
                  value={form.collectDate}
                  onChange={(event) => setForm({ ...form, collectDate: event.target.value })}
                  required
                />
              </Field>
              <Field label="Tanggal kirim" htmlFor="collect-plan-delivery">
                <input
                  id="collect-plan-delivery"
                  className="input"
                  type="date"
                  value={form.deliveryDate}
                  onChange={(event) => setForm({ ...form, deliveryDate: event.target.value })}
                />
              </Field>
              <Field label="Periode" htmlFor="collect-plan-period" hint="Opsional, 1–16">
                <input
                  id="collect-plan-period"
                  className="input"
                  type="number"
                  min={1}
                  max={16}
                  value={form.period}
                  onChange={(event) => setForm({ ...form, period: event.target.value })}
                />
              </Field>
              <Field label="Shift collect" htmlFor="collect-plan-shift">
                <select
                  id="collect-plan-shift"
                  className="select"
                  value={form.collectShift}
                  onChange={(event) => setForm({ ...form, collectShift: Number(event.target.value) as 1 | 2 })}
                >
                  <option value={1}>Shift 1</option>
                  <option value={2}>Shift 2</option>
                </select>
              </Field>
              <Field label="Line" htmlFor="collect-plan-line">
                <input
                  id="collect-plan-line"
                  className="input"
                  list="collect-plan-lines"
                  value={form.line}
                  onChange={(event) => setForm({ ...form, line: event.target.value })}
                  required
                />
                <datalist id="collect-plan-lines">
                  {lines.map((line) => <option key={line} value={line} />)}
                </datalist>
              </Field>
              <Field
                label="Part number"
                htmlFor="collect-plan-part"
                hint={hasScanHistory ? 'Part number terkunci karena plan sudah punya scan.' : undefined}
              >
                <input
                  id="collect-plan-part"
                  className="input"
                  list="collect-plan-parts"
                  disabled={hasScanHistory}
                  value={form.partNumber}
                  onChange={(event) => setForm({ ...form, partNumber: event.target.value })}
                  required
                />
                <datalist id="collect-plan-parts">
                  {partNumbers.map((partNumber) => <option key={partNumber} value={partNumber} />)}
                </datalist>
              </Field>
              <Field label="Plan pcs" htmlFor="collect-plan-pcs">
                <input
                  id="collect-plan-pcs"
                  className="input"
                  type="number"
                  min={1}
                  step={1}
                  value={form.planPcs}
                  onChange={(event) => setForm({ ...form, planPcs: event.target.value })}
                  required
                />
              </Field>
              <Field label="Catatan" htmlFor="collect-plan-note">
                <input
                  id="collect-plan-note"
                  className="input"
                  value={form.note}
                  onChange={(event) => setForm({ ...form, note: event.target.value })}
                />
              </Field>
            </div>
            <div className="info-grid" style={{ marginTop: 12 }}>
              <div className="info-item">
                <span className="info-label">Qty per kanban (master)</span>
                <span className="info-value info-value--strong">
                  {preview ? formatNumber(preview.qtyPerKanbanMaster) : '—'}
                </span>
              </div>
              <div className="info-item">
                <span className="info-label">Plan kanban</span>
                <span className="info-value info-value--strong">
                  {preview ? `${formatNumber(preview.planKanban)} kanban` : '—'}
                </span>
              </div>
            </div>
            <div className="form-actions">
              <Button type="submit" variant="primary" loading={saving} leftIcon={<ClipboardList size={15} />}>
                {editingId ? 'Simpan perubahan' : 'Simpan rencana'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  resetForm()
                  setShowForm(false)
                }}
              >
                Batal
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">Daftar rencana collect</h2>
            <p className="section-sub">Counter scanned, sisa, dan over berasal dari database; status non-aktif tidak cocok dengan scan masuk.</p>
          </div>
          <Badge tone="neutral">{plans.length} rencana</Badge>
        </div>
        <DataTable
          columns={columns}
          rows={plans}
          rowKey={(plan) => plan.id}
          minWidth={1100}
          emptyMessage="Belum ada rencana collect."
        />
      </section>
    </div>
  )
}
