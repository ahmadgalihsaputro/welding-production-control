import { useId, type ReactNode } from 'react'
import { Boxes, Store } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { usePreferences } from '../../contexts/PreferencesContext'
import type { DashboardProductionProgress, StockStorePoint } from '../../lib/dashboardApi'
import { formatNumber } from '../../lib/utils'
import { axisTicks, niceMax, smoothPath, type Point } from '../../components/charts/chartUtils'

const WIDTH = 520
const HEIGHT = 250
const PADDING = { top: 22, right: 16, bottom: 56, left: 48 }
const ACTUAL = '#0ea5e9'
const ACTUAL_SUB = '#10b981'
const OVER = '#ef4444'
const CAPACITY = '#94a3b8'

function chartWidth(count: number) {
  return Math.max(WIDTH, count * 64 + PADDING.left + PADDING.right)
}

function tickLabel(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`
  if (value >= 10_000) return `${Math.round(value / 1_000)} rb`
  return new Intl.NumberFormat('id-ID').format(value)
}

function shortLabel(name: string) {
  return name.length > 13 ? `${name.slice(0, 12)}…` : name
}

function ChartAxis({
  ticks,
  maxValue,
  height,
  width,
}: {
  ticks: number[]
  maxValue: number
  height: number
  width: number
}) {
  const plotHeight = height - PADDING.top - PADDING.bottom
  const yAt = (value: number) => PADDING.top + plotHeight - (value / maxValue) * plotHeight
  return (
    <>
      {ticks.map((tick) => {
        const y = yAt(tick)
        return (
          <g key={tick}>
            <line
              className="chart-grid-line"
              x1={PADDING.left}
              x2={width - PADDING.right}
              y1={y}
              y2={y}
            />
            <text x={PADDING.left - 10} y={y + 3.5} textAnchor="end" className="stock-store-axis-label">
              {tickLabel(tick)}
            </text>
          </g>
        )
      })}
    </>
  )
}

function BarStockChart({ points, label }: { points: StockStorePoint[]; label: string }) {
  const width = chartWidth(points.length)
  const plotWidth = width - PADDING.left - PADDING.right
  const plotHeight = HEIGHT - PADDING.top - PADDING.bottom
  const maxValue = niceMax(Math.max(1, ...points.flatMap((point) => [point.actual, point.max])))
  const ticks = axisTicks(maxValue, 4)
  const yAt = (value: number) => PADDING.top + plotHeight - (value / maxValue) * plotHeight
  const slot = plotWidth / Math.max(points.length, 1)
  const barWidth = Math.min(34, slot * 0.56)

  return (
    <div className="stock-store-chart-scroll">
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        style={{ width, minWidth: width }}
        role="img"
        aria-label={label}
      >
        <ChartAxis ticks={ticks} maxValue={maxValue} height={HEIGHT} width={width} />
        {points.map((point, index) => {
          const center = PADDING.left + slot * (index + 0.5)
          const actualY = yAt(point.actual)
          const maxY = yAt(point.max)
          const bottom = HEIGHT - PADDING.bottom
          return (
            <g key={point.name}>
              <title>
                {point.name}: {formatNumber(point.actual)} / {formatNumber(point.max)} pcs
              </title>
              {point.max > 0 && (
                <rect
                  x={center - barWidth / 2}
                  y={maxY}
                  width={barWidth}
                  height={Math.max(bottom - maxY, 0)}
                  rx={4}
                  fill={CAPACITY}
                  opacity={0.25}
                />
              )}
              <rect
                x={center - barWidth * 0.32}
                y={actualY}
                width={barWidth * 0.64}
                height={Math.max(bottom - actualY, 0)}
                rx={4}
                fill={point.over ? OVER : ACTUAL}
              />
              <text
                x={center}
                y={Math.max(actualY - 6, 12)}
                textAnchor="middle"
                className={`stock-store-value${point.over ? ' is-over' : ''}`}
              >
                {formatNumber(point.actual)}
              </text>
              <text
                x={center}
                y={bottom + 14}
                textAnchor="end"
                transform={`rotate(-35 ${center} ${bottom + 14})`}
                className="stock-store-x-label"
              >
                {shortLabel(point.name)}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function LineStockChart({ points, label }: { points: StockStorePoint[]; label: string }) {
  const gradientId = useId().replace(/:/g, '')
  const width = chartWidth(points.length)
  const plotWidth = width - PADDING.left - PADDING.right
  const plotHeight = HEIGHT - PADDING.top - PADDING.bottom
  const maxValue = niceMax(Math.max(1, ...points.flatMap((point) => [point.actual, point.max])))
  const ticks = axisTicks(maxValue, 4)
  const yAt = (value: number) => PADDING.top + plotHeight - (value / maxValue) * plotHeight
  const xAt = (index: number) =>
    points.length <= 1
      ? PADDING.left + plotWidth / 2
      : PADDING.left + (index / (points.length - 1)) * plotWidth
  const actualPoints: Point[] = points.map((point, index) => ({ x: xAt(index), y: yAt(point.actual) }))
  const maxPoints: Point[] = points.map((point, index) => ({ x: xAt(index), y: yAt(point.max) }))
  const actualPath = smoothPath(actualPoints)
  const maxPath = smoothPath(maxPoints)
  const bottom = HEIGHT - PADDING.bottom
  const areaPath = actualPoints.length > 0
    ? `${actualPath} L ${actualPoints.at(-1)!.x} ${bottom} L ${actualPoints[0].x} ${bottom} Z`
    : ''

  return (
    <div className="stock-store-chart-scroll">
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        style={{ width, minWidth: width }}
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id={`${gradientId}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={ACTUAL_SUB} stopOpacity="0.26" />
            <stop offset="100%" stopColor={ACTUAL_SUB} stopOpacity="0" />
          </linearGradient>
        </defs>
        <ChartAxis ticks={ticks} maxValue={maxValue} height={HEIGHT} width={width} />
        {areaPath && <path d={areaPath} fill={`url(#${gradientId}-fill)`} />}
        {maxPath && (
          <path
            d={maxPath}
            fill="none"
            stroke={CAPACITY}
            strokeWidth={2}
            strokeDasharray="6 5"
            strokeLinecap="round"
          />
        )}
        {actualPath && (
          <path d={actualPath} fill="none" stroke={ACTUAL_SUB} strokeWidth={2.5} strokeLinecap="round" />
        )}
        {points.map((point, index) => {
          const x = xAt(index)
          const y = yAt(point.actual)
          return (
            <g key={point.name}>
              <title>
                {point.name}: {formatNumber(point.actual)} / {formatNumber(point.max)} pcs
              </title>
              {point.over && (
                <circle cx={x} cy={y} r={9} fill={OVER} opacity={0.18} />
              )}
              <circle
                cx={x}
                cy={y}
                r={point.over ? 5 : 4}
                fill={point.over ? OVER : ACTUAL_SUB}
                stroke="var(--surface, #fff)"
                strokeWidth={2}
              />
              <text
                x={x}
                y={bottom + 14}
                textAnchor="end"
                transform={`rotate(-35 ${x} ${bottom + 14})`}
                className="stock-store-x-label"
              >
                {shortLabel(point.name)}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function StockStoreCard({
  title,
  subtitle,
  points,
  variant,
  modeLabel,
  emptyText,
  icon,
}: {
  title: string
  subtitle: string
  points: StockStorePoint[]
  variant: 'bar' | 'line'
  modeLabel: string
  emptyText: string
  icon: ReactNode
}) {
  const { t } = usePreferences()
  const overCount = points.filter((point) => point.over).length

  return (
    <section className="card chart-card stock-store-card">
      <div className="chart-card__head">
        <div>
          <h2 className="section-title section-title--icon">
            {icon}
            {title}
          </h2>
          <p className="section-sub">{subtitle}</p>
        </div>
        <Badge tone={overCount > 0 ? 'danger' : 'info'}>
          {overCount > 0 ? `${overCount} ${t('over kapasitas', 'over capacity')}` : modeLabel}
        </Badge>
      </div>

      {points.length === 0 ? (
        <div className="empty-state production-progress__empty">
          <p>{emptyText}</p>
        </div>
      ) : (
        <figure className="production-progress__figure">
          {variant === 'bar'
            ? <BarStockChart points={points} label={`${title} ${t('perbandingan stok aktual dan kapasitas maksimum', 'actual stock versus maximum capacity')}`} />
            : <LineStockChart points={points} label={`${title} ${t('garis stok aktual dan kapasitas maksimum', 'actual stock and maximum capacity lines')}`} />}
          <figcaption className="stock-store-legend small muted">
            <span className="stock-store-legend__item">
              <span
                className="stock-store-legend__swatch"
                style={{ background: variant === 'bar' ? ACTUAL : ACTUAL_SUB }}
              />
              {t('Stok aktual', 'Actual stock')}
            </span>
            <span className="stock-store-legend__item">
              <span className="stock-store-legend__swatch stock-store-legend__swatch--capacity" />
              {t('Kapasitas maksimum', 'Maximum capacity')}
            </span>
            {overCount > 0 && (
              <span className="stock-store-legend__item">
                <span className="stock-store-legend__swatch" style={{ background: OVER }} />
                {t('Over kapasitas', 'Over capacity')}
              </span>
            )}
            <span className="stock-store-legend__note">{modeLabel}</span>
          </figcaption>
        </figure>
      )}
    </section>
  )
}

export function StockStoreCharts({
  data,
  lineLabel,
}: {
  data: Pick<DashboardProductionProgress, 'line' | 'stockStore'>
  lineLabel: string
}) {
  const { t } = usePreferences()
  const allLines = data.line === 'all'
  const modeLabel = allLines
    ? t('Rata-rata per line', 'Average per line')
    : `${lineLabel} · ${t('Per part', 'Per part')}`
  const subtitle = allLines
    ? t('Rata-rata stok per part untuk setiap line', 'Average stock per part for each line')
    : t('Stok store per part di line terpilih', 'Store stock per part in the selected line')

  return (
    <div className="stock-store-grid">
      <StockStoreCard
        title={t('Stock Store Assy', 'Assy Store Stock')}
        subtitle={subtitle}
        points={data.stockStore.assy}
        variant="bar"
        modeLabel={modeLabel}
        emptyText={t('Belum ada data stok Assy untuk pilihan ini.', 'No Assy stock data for this selection.')}
        icon={<Store size={18} aria-hidden="true" />}
      />
      <StockStoreCard
        title={t('Stock Store Sub Assy', 'Sub Assy Store Stock')}
        subtitle={subtitle}
        points={data.stockStore.subAssy}
        variant="line"
        modeLabel={modeLabel}
        emptyText={t('Belum ada data stok Sub Assy untuk pilihan ini.', 'No Sub Assy stock data for this selection.')}
        icon={<Boxes size={18} aria-hidden="true" />}
      />
    </div>
  )
}
