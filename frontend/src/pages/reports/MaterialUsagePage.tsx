import { PackageMinus, PackagePlus, RefreshCw, Scale, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { BarChart } from '../../components/charts/BarChart'
import { DonutChart } from '../../components/charts/DonutChart'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { Field } from '../../components/ui/Field'
import { PageHeader } from '../../components/ui/PageHeader'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { StatCard } from '../../components/ui/StatCard'
import { usePreferences } from '../../contexts/PreferencesContext'
import { describeApiError } from '../../lib/api'
import { getMaterialUsage, type MaterialUsageRow } from '../../lib/reportApi'
import { formatNumber, formatPercent } from '../../lib/utils'

const periodDays: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 }

function rangeStart(days: number): string {
  const start = new Date()
  start.setDate(start.getDate() - (days - 1))
  return start.toISOString().slice(0, 10)
}

export function MaterialUsagePage() {
  const { t } = usePreferences()
  const [period, setPeriod] = useState('30d')
  const [view, setView] = useState('all')
  const [rows, setRows] = useState<MaterialUsageRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setRows(await getMaterialUsage({ from: rangeStart(periodDays[period] ?? 30) }))
      setUpdatedAt(new Date().toLocaleString())
    } catch (loadError) {
      setRows([])
      setError(describeApiError(loadError, t('Material usage gagal dimuat.', 'Material usage failed to load.')))
    } finally {
      setLoading(false)
    }
  }, [period, t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const usageRows = rows.map((row) => ({
    ...row,
    id: row.partNumber,
    variance: row.plannedPcs > 0 ? ((row.netPcs - row.plannedPcs) / row.plannedPcs) * 100 : 0,
  }))
  const totalPlanned = usageRows.reduce((sum, row) => sum + row.plannedPcs, 0)
  const totalRequested = usageRows.reduce((sum, row) => sum + row.requestedPcs, 0)
  const totalConsumed = usageRows.reduce((sum, row) => sum + row.consumedPcs, 0)
  const totalReturned = usageRows.reduce((sum, row) => sum + row.returnedPcs, 0)
  const totalNet = usageRows.reduce((sum, row) => sum + row.netPcs, 0)
  const plannedRows = usageRows.filter((row) => row.plannedPcs > 0)
  const withinToleranceCount = plannedRows.filter((row) => Math.abs(row.variance) <= 5).length
  const overToleranceCount = plannedRows.length - withinToleranceCount

  const columns: Column<(typeof usageRows)[number]>[] = [
    {
      key: 'part',
      header: 'Part Number',
      render: (row) => <span className="cell-main mono">{row.partNumber}</span>,
    },
    { key: 'planned', header: t('Planned', 'Planned'), align: 'right', render: (row) => <span className="mono muted">{formatNumber(row.plannedPcs)}</span> },
    { key: 'requested', header: t('Diminta', 'Requested'), align: 'right', render: (row) => <span className="mono">{formatNumber(row.requestedPcs)}</span> },
    { key: 'consumed', header: t('Keluar', 'Consumed'), align: 'right', render: (row) => <span className="mono">{formatNumber(row.consumedPcs)}</span> },
    { key: 'returned', header: t('Kembali', 'Returned'), align: 'right', render: (row) => <span className="mono">{formatNumber(row.returnedPcs)}</span> },
    { key: 'net', header: 'Net', align: 'right', render: (row) => <span className="mono strong">{formatNumber(row.netPcs)}</span> },
    {
      key: 'variance',
      header: t('Selisih vs planned', 'Variance vs planned'),
      render: (row) =>
        row.plannedPcs === 0 ? (
          <span className="muted small">{t('Tanpa planned', 'No plan')}</span>
        ) : (
          <div className="row" style={{ gap: 7, minWidth: 130 }}>
            <Badge tone={Math.abs(row.variance) > 5 ? 'danger' : row.variance !== 0 ? 'warning' : 'success'}>
              {row.variance > 0 ? '+' : ''}
              {formatPercent(row.variance)}
            </Badge>
            <ProgressBar
              value={Math.min((Math.abs(row.variance) / 10) * 100, 100)}
              thin
              tone={Math.abs(row.variance) > 5 ? 'orange' : 'green'}
              className="progress--grow"
            />
          </div>
        ),
    },
  ]

  const composition = [
    { label: t('Material keluar', 'Consumed'), value: totalConsumed, color: '#f97316' },
    { label: t('Material kembali', 'Returned'), value: totalReturned, color: '#38bdf8' },
  ]

  return (
    <div className="page">
      <PageHeader
        eyebrow="Reports"
        title="Material Usage"
        subtitle={t(
          'Material yang direncanakan, diminta, keluar, dan kembali. Semua angka berasal dari collect plan, material request, dan ledger stok backend.',
          'Planned, requested, consumed, and returned material. Every figure comes from collect plans, material requests, and the backend stock ledger.',
        )}
        meta={
          <>
            <span className="page-meta__item">
              <Scale size={12} /> {usageRows.length} part number
            </span>
            <span className="page-meta__item">
              <TriangleAlert size={12} /> {t('Toleransi variance 5%', 'Variance tolerance 5%')}
            </span>
            {updatedAt && (
              <span className="page-meta__item">
                <RefreshCw size={12} /> {t('Diperbarui', 'Updated')} {updatedAt}
              </span>
            )}
          </>
        }
        actions={
          <Button variant="secondary" leftIcon={<RefreshCw size={15} />} onClick={() => void loadData()} disabled={loading}>
            {t('Muat ulang', 'Refresh')}
          </Button>
        }
      />

      <Callout tone="info">
        {t(
          'Requested hanyalah permintaan material. Consumed dihitung dari transaksi Collect Pickup yang belum dibalik (reversal), bukan dari permintaan.',
          'Requested is only a material request. Consumed counts unreversed Collect Pickup transactions, not requests.',
        )}
      </Callout>

      {error && (
        <Callout tone="danger" title={t('Material usage tidak tersedia', 'Material usage unavailable')}>
          {error}
        </Callout>
      )}
      {loading && <Callout tone="info">{t('Memuat data material…', 'Loading material data…')}</Callout>}

      <div className="kpi-grid">
        <StatCard label="Planned" value={formatNumber(totalPlanned)} suffix="pcs" icon={PackagePlus} tone="orange" note={t('Dari collect plan', 'From collect plans')} />
        <StatCard label={t('Diminta', 'Requested')} value={formatNumber(totalRequested)} suffix="pcs" icon={PackagePlus} tone="sky" note={t('Dari material request', 'From material requests')} />
        <StatCard label={t('Keluar', 'Consumed')} value={formatNumber(totalConsumed)} suffix="pcs" icon={PackageMinus} tone="amber" note={t('Collect Pickup', 'Collect Pickup')} />
        <StatCard label={t('Net usage', 'Net usage')} value={formatNumber(totalNet)} suffix="pcs" icon={Scale} tone="green" note={t('Keluar − kembali', 'Consumed − returned')} />
      </div>

      <section className="card">
        <div className="report-filters">
          <Field label={t('Periode', 'Period')} htmlFor="usage-period">
            <select id="usage-period" className="select" value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="7d">{t('7 hari terakhir', 'Last 7 days')}</option>
              <option value="30d">{t('30 hari terakhir', 'Last 30 days')}</option>
              <option value="90d">{t('90 hari terakhir', 'Last 90 days')}</option>
            </select>
          </Field>
          <Field label={t('Tampilan', 'View')} htmlFor="usage-view">
            <select id="usage-view" className="select" value={view} onChange={(event) => setView(event.target.value)}>
              <option value="all">{t('Semua part', 'All parts')}</option>
              <option value="variance">{t('Hanya selisih', 'Variance only')}</option>
            </select>
          </Field>
          <div className="field">
            <span className="field-label">{t('Sumber data', 'Data source')}</span>
            <Badge tone="sky">{t('Backend ledger', 'Backend ledger')}</Badge>
          </div>
        </div>
      </section>

      <div className="report-chart-grid">
        <section className="card chart-card">
          <div className="chart-card__head">
            <div>
              <h2 className="section-title">{t('Material keluar vs kembali', 'Consumed vs returned')}</h2>
              <p className="section-sub">{t('Per part number (pcs)', 'Per part number (pcs)')}</p>
            </div>
            <Badge tone="sky">Usage</Badge>
          </div>
          {usageRows.length > 0 ? (
            <BarChart
              labels={usageRows.map((row) => row.partNumber)}
              height={268}
              ariaLabel={t('Grafik material keluar dan kembali per part number', 'Consumed and returned material chart per part number')}
              series={[
                { name: t('Keluar', 'Consumed'), color: '#f97316', values: usageRows.map((row) => row.consumedPcs) },
                { name: t('Kembali', 'Returned'), color: '#38bdf8', values: usageRows.map((row) => row.returnedPcs) },
              ]}
            />
          ) : (
            <p className="muted">{t('Belum ada transaksi material pada periode ini.', 'No material transactions in this period.')}</p>
          )}
        </section>

        <section className="card section-card">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Komposisi material', 'Material composition')}</h2>
              <p className="section-sub">{t('Keluar dan kembali', 'Consumed and returned')}</p>
            </div>
          </div>
          <DonutChart data={composition} size={172} centerValue={formatNumber(totalNet)} centerLabel="pcs net" />
          {plannedRows.length > 0 ? (
            <Callout tone={overToleranceCount > 0 ? 'warning' : 'success'} className="callout" style={{ marginTop: 14 }}>
              <span className="row" style={{ gap: 6 }}>
                <TriangleAlert size={13} /> {withinToleranceCount}/{plannedRows.length} {t('part dalam toleransi 5% terhadap planned.', 'parts within 5% of planned.')}
              </span>
            </Callout>
          ) : (
            <Callout tone="info" className="callout" style={{ marginTop: 14 }}>
              {t('Belum ada collect plan pada periode ini, jadi variance tidak dihitung.', 'No collect plans in this period, so variance is not calculated.')}
            </Callout>
          )}
        </section>
      </div>

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('Detail material usage', 'Material usage details')}</h2>
            <p className="section-sub">{t('Planned, diminta, keluar, kembali, dan net', 'Planned, requested, consumed, returned, and net')}</p>
          </div>
          <Badge tone="neutral">{view === 'all' ? t('Semua part', 'All parts') : t('Selisih saja', 'Variance only')}</Badge>
        </div>
        <DataTable
          columns={columns}
          rows={view === 'variance' ? usageRows.filter((row) => row.plannedPcs > 0 && row.variance !== 0) : usageRows}
          rowKey={(row) => row.id}
          minWidth={860}
          footer={<span className="muted small">{t('Variance = (net usage − planned) ÷ planned × 100%', 'Variance = (net usage − planned) ÷ planned × 100%')}</span>}
        />
      </section>
    </div>
  )
}
