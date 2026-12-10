import { AlertTriangle, FileWarning, RefreshCw, ShieldAlert, Target } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { useAuth } from '../../contexts/AuthContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { describeApiError } from '../../lib/api'
import { getNgReport, type NgReportRecord } from '../../lib/reportApi'
import { formatPercent } from '../../lib/utils'

const ngColors = ['#f97316', '#38bdf8', '#f59e0b', '#ef4444', '#8b5cf6']
const periodDays: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 }

function rangeStart(days: number): string {
  const start = new Date()
  start.setDate(start.getDate() - (days - 1))
  return start.toISOString().slice(0, 10)
}

interface NgRow {
  id: string
  date: string
  partNumber: string
  type: string
  line: string
  shift: string
  count: number
  share: number
}

export function NgReportPage() {
  const { activeLine, activeWorkArea } = useAuth()
  const { t, formatDate } = usePreferences()
  const [shift, setShift] = useState('all')
  const [part, setPart] = useState('all')
  const [period, setPeriod] = useState('30d')
  const [records, setRecords] = useState<NgReportRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')

  const lineLabel = activeWorkArea?.label ?? (activeLine === 'all' ? 'All lines' : activeLine)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await getNgReport({ from: rangeStart(periodDays[period] ?? 30) })
      setRecords(response.records)
      setUpdatedAt(new Date().toLocaleString())
    } catch (loadError) {
      setRecords([])
      setError(describeApiError(loadError, t('Laporan NG gagal dimuat.', 'NG report failed to load.')))
    } finally {
      setLoading(false)
    }
  }, [period, t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const lineRecords = useMemo(
    () =>
      records.filter((record) => {
        if (!activeWorkArea) return activeLine === 'all' || record.line === activeLine
        if (record.line !== activeWorkArea.line) return false
        return activeWorkArea.partNumbers.length === 0 || activeWorkArea.partNumbers.includes(record.partNumber)
      }),
    [records, activeLine, activeWorkArea],
  )

  const rowsWithShare = useMemo(() => {
    const filtered = lineRecords.filter(
      (record) =>
        (shift === 'all' || String(record.shift) === shift.replace('Shift ', '')) &&
        (part === 'all' || record.partNumber === part),
    )
    const total = filtered.reduce((sum, record) => sum + record.ng, 0)
    return filtered
      .map(
        (record): NgRow => ({
          id: record.id,
          date: record.date,
          partNumber: record.partNumber,
          type: record.type,
          line: record.line,
          shift: String(record.shift),
          count: record.ng,
          share: total > 0 ? (record.ng / total) * 100 : 0,
        }),
      )
      .sort((a, b) => b.count - a.count)
  }, [lineRecords, shift, part])

  const totalNg = rowsWithShare.reduce((sum, row) => sum + row.count, 0)
  const topPart = rowsWithShare[0]

  const pareto = useMemo(() => {
    const totals = new Map<string, number>()
    for (const row of rowsWithShare) totals.set(row.partNumber, (totals.get(row.partNumber) ?? 0) + row.count)
    return Array.from(totals.entries())
      .map(([partNumber, ng]) => ({ partNumber, ng }))
      .sort((a, b) => b.ng - a.ng)
  }, [rowsWithShare])

  const columns: Column<NgRow>[] = [
    {
      key: 'date',
      header: t('Tanggal', 'Date'),
      render: (row) => (
        <div className="cell-stack">
          <span className="cell-main">{formatDate(row.date)}</span>
          <span className="cell-sub">{row.line} · {row.type}</span>
        </div>
      ),
    },
    { key: 'part', header: 'Part Number', render: (row) => <span className="mono strong">{row.partNumber}</span> },
    { key: 'shift', header: 'Shift', render: (row) => <Badge tone="neutral">Shift {row.shift}</Badge> },
    { key: 'count', header: t('Jumlah', 'Qty'), align: 'right', render: (row) => <span className="mono strong">{row.count} pcs</span> },
    {
      key: 'share',
      header: 'Share',
      render: (row) => (
        <div className="stock-level">
          <div className="stock-level__top">
            <strong>{formatPercent(row.share)}</strong>
            <span>{t('dari total NG', 'of total NG')}</span>
          </div>
          <ProgressBar value={row.share} thin tone={row.share > 30 ? 'orange' : 'sky'} />
        </div>
      ),
    },
  ]

  const donutData = pareto.map((row, index) => ({
    label: row.partNumber,
    value: row.ng,
    color: ngColors[index % ngColors.length],
  }))

  return (
    <div className="page">
      <PageHeader
        eyebrow="Reports"
        title="NG Report"
        subtitle={t(
          'Defect berdasarkan part number, line, dan shift. Semua angka berasal dari catatan NG yang tersimpan di backend.',
          'Defects by part number, line, and shift. Every figure comes from NG records stored in the backend.',
        )}
        meta={
          <>
            <span className="page-meta__item">
              <FileWarning size={12} /> {totalNg} pcs NG · {lineLabel}
            </span>
            <span className="page-meta__item">
              <Target size={12} /> {t('Target NG < 1,5%', 'NG target < 1.5%')}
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
          'Kategori penyebab NG belum dicatat di backend. Halaman ini mengelompokkan NG berdasarkan part number dan tidak menampilkan alasan contoh.',
          'NG cause categories are not recorded in the backend. This page groups NG by part number and shows no demo causes.',
        )}
      </Callout>

      {error && (
        <Callout tone="danger" title={t('Laporan NG tidak tersedia', 'NG report unavailable')}>
          {error}
        </Callout>
      )}
      {loading && <Callout tone="info">{t('Memuat catatan NG…', 'Loading NG records…')}</Callout>}

      <div className="kpi-grid">
        <StatCard label="Total NG" value={String(totalNg)} suffix="pcs" icon={FileWarning} tone="red" note={t('Baris terfilter', 'Filtered rows')} />
        <StatCard label="NG rate" value="—" icon={Target} tone="amber" note={t('Butuh data OK dari laporan produksi', 'Needs OK data from production report')} />
        <StatCard label="Top part" value={topPart?.partNumber ?? '—'} icon={AlertTriangle} tone="orange" note={topPart ? `${topPart.count} pcs NG` : t('Tidak ada data NG', 'No NG data')} />
        <StatCard label={t('Part terdampak', 'Affected parts')} value={String(pareto.length)} suffix="PN" icon={ShieldAlert} tone="sky" note={lineLabel} />
      </div>

      <section className="card">
        <div className="report-filters">
          <Field label={t('Periode', 'Period')} htmlFor="ng-period">
            <select id="ng-period" className="select" value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="7d">{t('7 hari terakhir', 'Last 7 days')}</option>
              <option value="30d">{t('30 hari terakhir', 'Last 30 days')}</option>
              <option value="90d">{t('90 hari terakhir', 'Last 90 days')}</option>
            </select>
          </Field>
          <Field label="Shift" htmlFor="ng-shift">
            <select id="ng-shift" className="select" value={shift} onChange={(event) => setShift(event.target.value)}>
              <option value="all">{t('Semua shift', 'All shifts')}</option>
              <option>Shift 1</option>
              <option>Shift 2</option>
            </select>
          </Field>
          <Field label="Part number" htmlFor="ng-part">
            <select id="ng-part" className="select" value={part} onChange={(event) => setPart(event.target.value)}>
              <option value="all">{t('Semua part', 'All parts')}</option>
              {[...new Set(lineRecords.map((record) => record.partNumber))].map((partNumber) => (
                <option key={partNumber} value={partNumber}>
                  {partNumber}
                </option>
              ))}
            </select>
          </Field>
          <div className="field">
            <span className="field-label">{t('Line aktif', 'Active line')}</span>
            <Badge tone="sky">{lineLabel}</Badge>
          </div>
        </div>
      </section>

      <div className="report-chart-grid">
        <section className="card chart-card">
          <div className="chart-card__head">
            <div>
              <h2 className="section-title">{t('Pareto NG per part', 'NG pareto by part')}</h2>
              <p className="section-sub">{t('Frekuensi defect (pcs)', 'Defect frequency (pcs)')}</p>
            </div>
            <Badge tone="orange">Pareto</Badge>
          </div>
          {pareto.length > 0 ? (
            <BarChart
              labels={pareto.map((row) => row.partNumber)}
              height={260}
              ariaLabel={t('Grafik pareto NG per part number', 'NG pareto chart by part number')}
              series={[{ name: 'NG', color: '#f97316', values: pareto.map((row) => row.ng) }]}
            />
          ) : (
            <p className="muted">{t('Belum ada data NG pada periode ini.', 'No NG data in this period.')}</p>
          )}
        </section>

        <section className="card section-card">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Komposisi NG', 'NG composition')}</h2>
              <p className="section-sub">{t('Share per part number', 'Share per part number')}</p>
            </div>
          </div>
          {donutData.length > 0 ? (
            <DonutChart data={donutData} size={172} centerValue={String(totalNg)} centerLabel="pcs NG" />
          ) : (
            <p className="muted">{t('Tidak ada data untuk ditampilkan.', 'Nothing to display.')}</p>
          )}
        </section>
      </div>

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('Detail NG', 'NG details')}</h2>
            <p className="section-sub">{rowsWithShare.length} {t('baris ditampilkan', 'rows shown')}</p>
          </div>
          <Badge tone="neutral">{shift === 'all' ? t('Semua shift', 'All shifts') : shift}</Badge>
        </div>
        <DataTable columns={columns} rows={rowsWithShare} rowKey={(row) => row.id} minWidth={760} />
      </section>
    </div>
  )
}
