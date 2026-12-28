import { Calendar, Plus, RefreshCw, Edit, Layers, Trash2, ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { PageHeader } from '../../components/ui/PageHeader'
import { SearchInput } from '../../components/ui/SearchInput'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { describeApiError } from '../../lib/api'
import {
  deleteWeeklyPlan,
  getWeeklyPlanOperationsStatus,
  listWeeklyPlans,
  type WeeklyPlanListResponse,
  type WeeklyProductionPlan,
  type WeeklyPlanStatus,
} from '../../lib/weeklyPlanApi'
import { canEditWeeklyPlan, isRobotGPilotPlan } from '../../lib/approvalReleaseView'
import {
  activeWeeklyPlanDays,
  activeWeeklyPlanLineDemand,
  activeWeeklyPlanLines,
  savedDayRows,
} from '../../lib/savedPlanView'
import { formatNumber, formatDateIndo } from '../../lib/utils'
import type { Tone } from '../../types'

const statusConfig: Record<WeeklyPlanStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'orange' },
  approved: { label: 'Disetujui', tone: 'success' },
  cancelled: { label: 'Dibatalkan', tone: 'danger' },
}

const statusOptions = [
  { value: 'active', label: 'Semua aktif' },
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Disetujui' },
  { value: 'released', label: 'Released' },
  { value: 'history', label: 'Riwayat' },
  { value: 'cancelled', label: 'Dibatalkan' },
]

export function WeeklyPlanListPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { confirm } = useConfirmation()
  const isAdmin = user?.role === 'admin'

  const [plans, setPlans] = useState<WeeklyProductionPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [operationsEnabled, setOperationsEnabled] = useState(false)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')
  const [page, setPage] = useState(1)
  const take = 20
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [query, setQuery] = useState('')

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
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1) }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response: WeeklyPlanListResponse = await listWeeklyPlans({
        status: statusFilter === 'active' ? undefined : statusFilter,
        search: query,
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
  }, [statusFilter, page, query])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleDelete = async (plan: WeeklyProductionPlan) => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh menghapus rencana.')
      return
    }
    const confirmed = await confirm({
      title: 'Hapus permanen rencana',
      message: `Hapus permanen ${plan.planNumber}? Rencana, History, dan seluruh antrean ASSY terkait akan dihapus dan tidak dapat dipulihkan.`,
      confirmLabel: 'Hapus permanen',
      cancelLabel: 'Jangan hapus',
      tone: 'danger',
    })
    if (!confirmed) return

    setDeleting(plan.id)
    setError('')
    setNotice('')

    try {
      await deleteWeeklyPlan(plan.id)
      setNotice(`Rencana ${plan.planNumber} berhasil dihapus.`)
      await loadData()
    } catch (deleteError) {
      setError(describeApiError(deleteError, 'Gagal menghapus rencana.'))
    } finally {
      setDeleting(null)
    }
  }

  const columns: Column<WeeklyProductionPlan>[] = [
    {
      key: 'planNumber',
      header: 'Nomor WPP',
      render: (plan) => (
        <div className="cell-stack">
          <button type="button" className="weekly-plan-link mono" onClick={() => navigate(`/production/weekly-plan/${plan.id}`)}>{plan.planNumber}</button>
          <span className="cell-sub">Rev {plan.revision}</span>
        </div>
      ),
    },
    {
      key: 'period',
      header: 'Periode Collect Actual',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main">{formatDateIndo(plan.periodStart)} – {formatDateIndo(plan.periodEnd)}</span>
          <span className="cell-sub">{plan.workingDays} hari kerja</span>
        </div>
      ),
    },
    {
      key: 'lineCount',
      header: 'Jumlah Line',
      align: 'right',
      render: (plan) => formatNumber(new Set(activeWeeklyPlanLines(plan.lines).map((line) => line.line)).size),
    },
    {
      key: 'partCount',
      header: 'Jumlah PN',
      align: 'right',
      render: (plan) => formatNumber(new Set(activeWeeklyPlanLines(plan.lines).map((line) => line.partNumber)).size),
    },
    {
      key: 'demand',
      header: 'Total Demand',
      align: 'right',
      render: (plan) => <strong className="mono">{formatNumber(activeWeeklyPlanLines(plan.lines).reduce((sum, line) => sum + activeWeeklyPlanLineDemand(line), 0))} pcs</strong>,
    },
    {
      key: 'createdAt',
      header: 'Tanggal Dibuat',
      render: (plan) => (
        <div className="cell-stack">
          <span className="cell-main">{formatDateIndo(plan.createdAt)}</span>
          <span className="cell-sub muted">{plan.createdByName}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (plan) => {
        const config = statusConfig[plan.status]
        const isReleased = plan.status === 'approved' && activeWeeklyPlanLines(plan.lines).some((line) =>
          activeWeeklyPlanDays(line.days).some((day) => day.releaseKey || day.releasedAt),
        )
        const isScheduledPilot = isReleased && isRobotGPilotPlan(plan)
        return (
          <div className="cell-stack">
            <Badge tone={isScheduledPilot ? 'success' : isReleased ? 'sky' : config.tone}>
              {isScheduledPilot ? 'Siap / Terjadwal' : isReleased ? 'Released' : config.label}
            </Badge>
          </div>
        )
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right' as const,
      render: (plan) => {
        const isReleased = plan.status === 'approved' && activeWeeklyPlanLines(plan.lines).some((line) =>
          activeWeeklyPlanDays(line.days).some((day) => day.releaseKey || day.releasedAt),
        )
        const editable = canEditWeeklyPlan(
          plan.status,
          isRobotGPilotPlan(plan),
          savedDayRows(plan.lines).length > 0,
          isReleased,
        ) && (plan.status === 'draft' || operationsEnabled)
        return (
          <div className="action-buttons">
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Layers size={14} />}
              onClick={() => navigate(`/production/weekly-plan/${plan.id}`)}
              aria-label={`Detail ${plan.planNumber}`}
              title="Detail & kalkulasi rencana"
            />
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Edit size={14} />}
              onClick={() => navigate(`/production/weekly-plan/edit/${plan.id}`)}
              disabled={!isAdmin || !editable || deleting === plan.id}
              aria-label={`Edit ${plan.planNumber}`}
              title={editable ? plan.status === 'draft' ? 'Edit rencana' : 'Edit jadwal' : 'Jadwal tidak dapat diedit saat ini'}
            />
            {isAdmin && ['draft', 'approved', 'cancelled'].includes(plan.status) && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<Trash2 size={14} />}
                loading={deleting === plan.id}
                onClick={() => handleDelete(plan)}
                aria-label={`Hapus permanen ${plan.planNumber}`}
                title="Hapus rencana dan History permanen"
              />
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="page weekly-plan-workspace weekly-plan-workspace--list">
      <PageHeader
        eyebrow="Production Control"
        title="Rencana Mingguan"
        subtitle="Rencana collect, alokasi, dan status produksi dalam satu daftar."
        meta={
          <>
            <span className="page-meta__item">
              <Calendar size={12} /> {total} rencana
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
                onClick={() => navigate('/production/weekly-plan/new')}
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

      <section className="card weekly-plan-panel">
        <div className="table-toolbar">
          <div className="toolbar-group">
            <div className="select-wrap">
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value)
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
            placeholder="Cari nomor WPP, Part Number, catatan…"
            className="search-inline"
          />
        </div>

        <DataTable
          columns={columns}
          rows={plans}
          rowKey={(row) => row.id}
          minWidth={980}
          compact
          emptyMessage={loading ? 'Memuat data rencana…' : 'Belum ada rencana produksi mingguan.'}
          footer={
            <>
              <span>
                Menampilkan <strong>{plans.length}</strong> dari {total} rencana • halaman {page} dari {totalPages || 1}
              </span>
              <span>
                {totalPages > 1 && (
                  <>
                    <Button variant="ghost" size="sm" aria-label="Halaman sebelumnya" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>
                      <ChevronLeft size={14} />
                    </Button>
                    <Button variant="ghost" size="sm" aria-label="Halaman berikutnya" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}>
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
