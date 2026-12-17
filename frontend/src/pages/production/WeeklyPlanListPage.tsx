import { Calendar, Plus, RefreshCw, Search, Edit, Layers, Trash2, ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { PageHeader } from '../../components/ui/PageHeader'
import { SearchInput } from '../../components/ui/SearchInput'
import { useAuth } from '../../contexts/AuthContext'
import { ApiError, describeApiError } from '../../lib/api'
import { cancelWeeklyPlan, listWeeklyPlans, type WeeklyPlanListResponse, type WeeklyProductionPlan, type WeeklyPlanStatus } from '../../lib/weeklyPlanApi'
import type { WeeklyPlanLine } from '../../types'
import { formatNumber, formatDateIndo } from '../../lib/utils'
import type { Tone } from '../../types'

const statusConfig: Record<WeeklyPlanStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'orange' },
  approved: { label: 'Disetujui', tone: 'success' },
  cancelled: { label: 'Dibatalkan', tone: 'danger' },
}

const statusOptions = [
  { value: 'active', label: 'Active' },
  { value: 'cancelled', label: 'Cancelled history' },
]

function newOperationKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function WeeklyPlanListPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'

  const [plans, setPlans] = useState<WeeklyProductionPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'active' | 'cancelled'>('active')
  const [page, setPage] = useState(1)
  const [take, setTake] = useState(20)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response: WeeklyPlanListResponse = await listWeeklyPlans({
        status: statusFilter === 'active' ? undefined : statusFilter,
        page,
        take,
      })
      setPlans(response.data)
      setTotal(response.total)
      setTotalPages(response.totalPages)
    } catch (loadError) {
      setError(describeApiError(loadError, 'Gagal memuat daftar rencana mingguan.'))
    } finally {
      setLoading(false)
    }
  }, [statusFilter, page, take])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const filteredPlans = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return plans
    return plans.filter((plan) =>
      plan.planNumber.toLowerCase().includes(needle) ||
      plan.notes?.toLowerCase().includes(needle) ||
      plan.lines.some((line) => line.partNumber.toLowerCase().includes(needle) || line.model.toLowerCase().includes(needle))
    )
  }, [plans, search])

  const handleCancel = async (plan: WeeklyProductionPlan) => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh membatalkan rencana.')
      return
    }
    if (!window.confirm(`Batalkan draft ${plan.planNumber}?`)) return

    setCancelling(plan.id)
    setError('')
    setNotice('')

    try {
      await cancelWeeklyPlan(plan.id, {})
      setNotice(`Rencana ${plan.planNumber} berhasil dibatalkan.`)
      await loadData()
    } catch (cancelError) {
      setError(describeApiError(cancelError, 'Gagal membatalkan rencana.'))
    } finally {
      setCancelling(null)
    }
  }

  const columns: Column<WeeklyProductionPlan>[] = [
    {
      key: 'planNumber',
      header: 'Nomor Rencana',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main mono strong">{plan.planNumber}</span>
          <span className="cell-sub">Rev {plan.revision} • {plan.workingDays} hari kerja</span>
        </div>
      ),
    },
    {
      key: 'period',
      header: 'Periode',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main">{formatDateIndo(plan.periodStart)} – {formatDateIndo(plan.periodEnd)}</span>
          <span className="cell-sub mono">{plan.periodStart.slice(0, 10)} to {plan.periodEnd.slice(0, 10)}</span>
        </div>
      ),
    },
    {
      key: 'parts',
      header: 'Part Number',
      render: (plan) => (
        <div className="cell-stack" style={{ maxWidth: 280 }}>
          <span className="cell-main">{plan.lines.map((l: WeeklyPlanLine) => l.partNumber).join(', ')}</span>
          <span className="cell-sub">{plan.lines.length} PN • Total {formatNumber(plan.lines.reduce((sum: number, l: WeeklyPlanLine) => sum + l.customerCollectQty, 0))} pcs</span>
        </div>
      ),
    },
    {
      key: 'masterData',
      header: 'Master Data',
      render: (plan) => {
        const missing = plan.lines.filter((l: WeeklyPlanLine) => l.masterDataStatus === 'MASTER_DATA_MISSING')
        if (missing.length === 0) return <Badge tone="success">OK</Badge>
        return (
          <div className="cell-stack">
            <Badge tone="warning">{missing.length}/{plan.lines.length} Missing</Badge>
            <span className="cell-sub muted">{missing.map((l: WeeklyPlanLine) => l.partNumber).join(', ')}</span>
          </div>
        )
      },
    },
    {
      key: 'createdBy',
      header: 'Dibuat Oleh',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main">{plan.createdByName}</span>
          <span className="cell-sub muted">{formatDateIndo(plan.createdAt)}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (plan) => {
        const config = statusConfig[plan.status]
        const isReleased = plan.status === 'approved' && plan.lines.some((line) =>
          line.days.some((day) => day.releaseKey || day.releasedAt),
        )
        return (
          <div className="cell-stack">
            <Badge tone={config.tone}>{config.label}</Badge>
            {isReleased && <Badge tone="success">Released</Badge>}
          </div>
        )
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'center' as const,
      render: (plan) => (
        <div className="action-buttons">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Layers size={14} />}
            onClick={() => window.location.href = `/production/weekly-plan/${plan.id}`}
            aria-label={`Detail ${plan.planNumber}`}
            title="Detail & kalkulasi rencana"
          />
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Edit size={14} />}
            onClick={() => window.location.href = `/production/weekly-plan/edit/${plan.id}`}
            disabled={plan.status !== 'draft' || cancelling === plan.id}
            aria-label={`Edit ${plan.planNumber}`}
            title={plan.status !== 'draft' ? 'Hanya draft yang bisa diedit' : 'Edit rencana'}
          />
          {plan.status === 'draft' && (
            <Button
              variant="danger"
              size="sm"
              leftIcon={<Trash2 size={14} />}
              loading={cancelling === plan.id}
              onClick={() => handleCancel(plan)}
              aria-label={`Batalkan ${plan.planNumber}`}
              title="Batalkan rencana"
            />
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="page">
      <PageHeader
        eyebrow="Production Control"
        title="Weekly Production Plan"
        subtitle="Rencana collect mingguan customer. Operator & Admin: lihat daftar. Admin: buat, edit, batalkan draft."
        meta={
          <>
            <span className="page-meta__item">
              <Calendar size={12} /> {total} rencana
            </span>
            <span className="page-meta__item">
              {plans.filter((p) => p.status === 'draft').length} draft
            </span>
          </>
        }
        actions={
          isAdmin && (
            <>
              <Button
                variant="secondary"
                leftIcon={<RefreshCw size={15} />}
                loading={loading}
                onClick={() => void loadData()}
              >
                Muat Ulang
              </Button>
              <Button
                variant="primary"
                leftIcon={<Plus size={15} />}
                onClick={() => window.location.href = '/production/weekly-plan/new'}
              >
                Buat Rencana Baru
              </Button>
            </>
          )
        }
      />

      {error && <Callout tone="danger" title="Gagal">{error}</Callout>}
      {notice && <Callout tone="success" title="Berhasil">{notice}</Callout>}
      {loading && plans.length === 0 && <Callout tone="info">Memuat data rencana…</Callout>}

      <section className="card">
        <div className="table-toolbar">
          <div className="toolbar-group">
            <div className="select-wrap">
              <select
                className="select"
                style={{ width: 180, height: 38, minHeight: 38 }}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'active' | 'cancelled')
                  setPage(1)
                }}
                aria-label="Filter status"
              >
                {statusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Cari nomor rencana, PN, model, catatan…"
            className="search-inline"
          />
        </div>

        <DataTable
          columns={columns}
          rows={filteredPlans}
          rowKey={(row) => row.id}
          minWidth={1300}
          emptyMessage={loading ? 'Memuat data rencana…' : 'Belum ada rencana produksi mingguan.'}
          footer={
            <>
              <span>
                Menampilkan <strong>{filteredPlans.length}</strong> dari {plans.length} rencana (halaman {page} dari {totalPages || 1})
              </span>
              <span>
                {totalPages > 1 && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>
                      <ChevronLeft size={14} />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}>
                      <ChevronRight size={14} />
                    </Button>
                  </>
                )}
              </span>
            </>
          }
        />
      </section>
    </div>
  )
}
