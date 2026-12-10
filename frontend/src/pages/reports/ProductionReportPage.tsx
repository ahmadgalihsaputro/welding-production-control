import { CalendarDays, Factory, FileBarChart2, RefreshCw, TrendingUp } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AreaChart } from '../../components/charts/AreaChart'
import { BarChart } from '../../components/charts/BarChart'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { Field } from '../../components/ui/Field'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { useAuth } from '../../contexts/AuthContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { describeApiError } from '../../lib/api'
import { getProductionReport, type ProductionReportRecord } from '../../lib/reportApi'
import { formatNumber, formatPercent } from '../../lib/utils'

const shifts = ['all', 'Shift 1', 'Shift 2']
const periodDays: Record<string, number> = { '7d': 7, '12d': 12, '30d': 30 }

function rangeStart(days: number): string {
  const start = new Date()
  start.setDate(start.getDate() - (days - 1))
  return start.toISOString().slice(0, 10)
}

interface ProductionRow {
  id: string
  date: string
  partNumber: string
  type: string
  process: string
  line: string
  shift: string
  actual: number
  ng: number
  ngRate: number
}

export function ProductionReportPage() {
  const { activeLine, activeWorkArea } = useAuth()
  const { t, formatDate } = usePreferences()
  const [shift, setShift] = useState('all')
  const [part, setPart] = useState('all')
  const [period, setPeriod] = useState('7d')
  const [records, setRecords] = useState<ProductionReportRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const lineLabel = activeWorkArea?.label ?? (activeLine === 'all' ? 'All lines' : activeLine)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await getProductionReport({ from: rangeStart(periodDays[period] ?? 7) })
      setRecords(response.records)
      setUpdatedAt(new Date().toLocaleString())
    } catch (loadError) {
      setRecords([])
      setError(describeApiError(loadError, t('Laporan produksi gagal dimuat.', 'Production report failed to load.')))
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
        if (activeWorkArea.partNumbers.length > 0) return activeWorkArea.partNumbers.includes(record.partNumber)
        return !activeWorkArea.process || record.process === activeWorkArea.process
      }),
    [records, activeLine, activeWorkArea],
  )

  const rows = useMemo(
    (): ProductionRow[] =>
      lineRecords
        .filter(
          (record) =>
            (shift === 'all' || String(record.shift) === shift.replace('Shift ', '')) &&
            (part === 'all' || record.partNumber === part),
        )
        .map((record) => {
          const output = record.ok + record.ng
          return {
            id: record.id,
            date: record.date,
            partNumber: record.partNumber,
            type: record.type,
            process: record.process,
            line: record.line,
            shift: String(record.shift),
            actual: record.ok,
            ng: record.ng,
            ngRate: output > 0 ? (record.ng / output) * 100 : 0,
          }
        }),
    [lineRecords, shift, part],
  )

  const totalActual = rows.reduce((sum, row) => sum + row.actual, 0)
  const totalNg = rows.reduce((sum, row) => sum + row.ng, 0)
  const totalOutput = totalActual + totalNg
  const ngRate = totalOutput > 0 ? (totalNg / totalOutput) * 100 : 0

  const columns: Column<ProductionRow>[] = [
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
    { key: 'actual', header: 'OK', align: 'right', render: (row) => <span className="mono strong">{formatNumber(row.actual)}</span> },
    { key: 'ng', header: 'NG', align: 'right', render: (row) => <span className={`mono ${row.ng > 0 ? 'text-red' : ''}`}>{row.ng}</span> },
    { key: 'ngRate', header: 'NG rate', align: 'right', render: (row) => <span className="mono">{formatPercent(row.ngRate)}</span> },
  ]

  const trend = useMemo(() => {
    const byDate = new Map<string, { assy: number; subAssy: number }>()
    for (const record of lineRecords) {
      const entry = byDate.get(record.date) ?? { assy: 0, subAssy: 0 }
      if (record.type === 'Assy') entry.assy += record.ok
      else if (record.type === 'Sub_Assy') entry.subAssy += record.ok
      byDate.set(record.date, entry)
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({ date, ...value }))
  }, [lineRecords])

  return (
    <div className="page">
      <PageHeader
        eyebrow="Reports"
        title="Production Report"
        subtitle={t(
          'Output Assy dan Sub Assy per tanggal, shift, dan part number. Semua angka berasal dari hasil produksi yang tersimpan di backend.',
          'Assy and Sub Assy output by date, shift, and part number. Every figure comes from production results stored in the backend.',
        )}
        meta={
          <>
            <span className="page-meta__item">
              <CalendarDays size={12} /> {period.replace('d', '')} {t('hari terakhir', 'last days')}
            </span>
            <span className="page-meta__item">
              <Factory size={12} /> {lineLabel}
            </span>
            {updatedAt && (
              <span className="page-meta__item">
                <RefreshCw size={12} /> {t('Diperbarui', 'Updated')} {updatedAt}
              </span>
            )}
          </>
        }
        actions={
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={15} />}
            onClick={() => void loadData()}
            disabled={loading}
          >
            {t('Muat ulang', 'Refresh')}
          </Button>
        }
      />

      <Callout tone="info">
        {t(
          'Target FSS belum tersedia di backend. Halaman ini hanya menampilkan hasil aktual dan NG; tidak ada angka target atau tren contoh.',
          'FSS targets are not available from the backend. This page only shows actual output and NG; no target or demo trend numbers.',
        )}
      </Callout>

      {error && (
        <Callout tone="danger" title={t('Laporan produksi tidak tersedia', 'Production report unavailable')}>
          {error}
        </Callout>
      )}
      {loading && <Callout tone="info">{t('Memuat hasil produksi…', 'Loading production results…')}</Callout>}

      <div className="kpi-grid">
        <StatCard label={t('Total OK', 'Total OK')} value={formatNumber(totalActual)} suffix="pcs" icon={TrendingUp} tone="orange" note={t('Baris terfilter', 'Filtered rows')} />
        <StatCard label="Total NG" value={String(totalNg)} suffix="pcs" icon={FileBarChart2} tone="red" note={t('Baris terfilter', 'Filtered rows')} />
        <StatCard label="NG rate" value={formatPercent(ngRate)} icon={FileBarChart2} tone={ngRate > 1.5 ? 'red' : 'green'} note={t('NG ÷ total output', 'NG ÷ total output')} />
        <StatCard label={t('Part number', 'Part numbers')} value={String(new Set(rows.map((row) => row.partNumber)).size)} suffix="PN" icon={Factory} tone="sky" note={lineLabel} />
      </div>

      <section className="card">
        <div className="report-filters">
          <Field label={t('Periode', 'Period')} htmlFor="prod-period">
            <select id="prod-period" className="select" value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="7d">{t('7 hari terakhir', 'Last 7 days')}</option>
              <option value="12d">{t('12 hari terakhir', 'Last 12 days')}</option>
              <option value="30d">{t('30 hari terakhir', 'Last 30 days')}</option>
            </select>
          </Field>
          <Field label="Shift" htmlFor="prod-shift">
            <select id="prod-shift" className="select" value={shift} onChange={(event) => setShift(event.target.value)}>
              {shifts.map((item) => (
                <option key={item} value={item}>
                  {item === 'all' ? t('Semua shift', 'All shifts') : item}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Part number" htmlFor="prod-part">
            <select id="prod-part" className="select" value={part} onChange={(event) => setPart(event.target.value)}>
              <option value="all">{t('Semua part number', 'All part numbers')}</option>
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
              <h2 className="section-title">{t('Output harian', 'Daily output')}</h2>
              <p className="section-sub">{t('OK Assy dan Sub Assy (pcs)', 'Assy and Sub Assy OK (pcs)')}</p>
            </div>
            <Badge tone="sky">Daily</Badge>
          </div>
          {trend.length > 0 ? (
            <AreaChart
              labels={trend.map((item) => formatDate(item.date))}
              height={270}
              ariaLabel={t('Grafik output produksi harian', 'Daily production output chart')}
              series={[
                { name: 'Assy', color: '#f97316', values: trend.map((item) => item.assy), area: true },
                { name: 'Sub Assy', color: '#10b981', values: trend.map((item) => item.subAssy), area: true },
              ]}
            />
          ) : (
            <p className="muted">{t('Belum ada data produksi pada periode ini.', 'No production data in this period.')}</p>
          )}
        </section>

        <section className="card chart-card">
          <div className="chart-card__head">
            <div>
              <h2 className="section-title">{t('Output per shift', 'Output per shift')}</h2>
              <p className="section-sub">{t('Perbandingan 2 shift (pcs)', 'Comparison of 2 shifts (pcs)')}</p>
            </div>
          </div>
          <BarChart
            labels={['Shift 1', 'Shift 2']}
            height={270}
            ariaLabel={t('Grafik output per shift', 'Output per shift chart')}
            series={[
              { name: 'OK', color: '#f97316', values: [1, 2].map((shiftNumber) =>
                lineRecords.filter((record) => record.shift === shiftNumber).reduce((sum, record) => sum + record.ok, 0),
              ) },
              { name: 'NG', color: '#38bdf8', values: [1, 2].map((shiftNumber) =>
                lineRecords.filter((record) => record.shift === shiftNumber).reduce((sum, record) => sum + record.ng, 0),
              ) },
            ]}
          />
          <div className="chart-card__foot">
            <span className="muted small">{lineLabel} · {t('dari data produksi terpilih', 'from selected production data')}</span>
            <Badge tone="neutral">{rows.length} {t('item', 'items')}</Badge>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('Detail produksi', 'Production details')}</h2>
            <p className="section-sub">{rows.length} {t('baris data', 'data rows')}</p>
          </div>
          <Badge tone="neutral">{period === '7d' ? t('7 hari', '7 days') : period === '12d' ? t('12 hari', '12 days') : t('30 hari', '30 days')}</Badge>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          minWidth={820}
          footer={<span className="muted small">{t('NG rate = NG ÷ (OK + NG) dari baris yang ditampilkan', 'NG rate = NG ÷ (OK + NG) for the displayed rows')}</span>}
        />
      </section>
    </div>
  )
}
