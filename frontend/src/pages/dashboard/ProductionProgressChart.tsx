import { useState } from 'react'
import { Activity, Eye, EyeOff } from 'lucide-react'
import { AreaChart } from '../../components/charts/AreaChart'
import { Badge } from '../../components/ui/Badge'
import { usePreferences } from '../../contexts/PreferencesContext'
import type { DashboardProductionProgress } from '../../lib/dashboardApi'
import { formatNumber, formatPercent } from '../../lib/utils'

const colors = ['#0ea5e9', '#f97316', '#10b981', '#8b5cf6', '#db2777', '#b77912', '#0891b2', '#6366f1']
const wibClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
})

export function ProductionProgressChart({ data, lineLabel }: {
  data: DashboardProductionProgress
  lineLabel: string
}) {
  const { t } = usePreferences()
  const [selected, setSelected] = useState<string[] | null>(null)
  const allLines = data.line === 'all'
  const groups = data.progress.map((group, index) => ({ ...group, color: colors[index % colors.length] }))
  const selectedGroups = selected && groups.filter((group) => selected.includes(group.name))
  const shown = selectedGroups?.length ? selectedGroups : allLines ? groups : groups.slice(0, 5)
  const shownNames = shown.map((group) => group.name)
  const toggleGroup = (name: string) => {
    const active = shownNames.includes(name)
    if (active && shownNames.length === 1) return
    setSelected(active ? shownNames.filter((key) => key !== name) : [...shownNames, name])
  }

  return (
    <section className="card chart-card production-progress">
      <div className="chart-card__head production-progress__head">
        <div>
          <h2 className="section-title section-title--icon">
            <Activity size={18} aria-hidden="true" />
            {t('Progres Produksi', 'Production Progress')}
          </h2>
          <p className="section-sub">
            {allLines ? t('Per line produksi', 'By production line') : `${lineLabel} · ${t('Per part', 'By part')}`}
          </p>
        </div>
        <Badge>{t('Total Shift 1–2', 'Shifts 1–2 combined')}</Badge>
      </div>

      {groups.length === 0 ? (
        <div className="empty-state production-progress__empty">
          <p>{t('Belum ada jadwal produksi yang dirilis untuk pilihan ini.', 'No production schedule has been released for this selection.')}</p>
        </div>
      ) : (
        <>
          <figure className="production-progress__figure">
            <AreaChart
              labels={data.hours.map((hour) => wibClock.format(new Date(hour)))}
              series={shown}
              height={280}
              stepped
              responsive
              minimumMax={100}
              showLegend={false}
              formatValue={formatPercent}
              formatTick={(tick) => `${tick}%`}
              ariaLabel={t('Grafik kumulatif persentase produksi per jam', 'Cumulative hourly production percentage chart')}
            />
            <figcaption className="production-progress__caption small muted">
              <span>{t('Aktual dihitung dari Kanban yang berhasil dicetak.', 'Actual output is based on successful Kanban prints.')}</span>
              <span>{t('Per jam (WIB)', 'Hourly (Jakarta time)')}</span>
            </figcaption>
          </figure>
          <div className="table-wrap production-progress__table">
            <table className="data-table table-compact">
              <caption>
                <strong>{t('Rincian produksi', 'Production breakdown')}</strong>
                {groups.length > 1 && (
                  <span className="small muted">{t('Pilih nama untuk atur garis grafik.', 'Select a name to toggle its line.')}</span>
                )}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{allLines ? t('Line', 'Line') : t('Part Number', 'Part Number')}</th>
                  <th scope="col" className="num">{t('Aktual / Target', 'Actual / Target')} <span>(pcs)</span></th>
                  <th scope="col" className="num">{t('Progres', 'Progress')}</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => {
                  const displayed = shownNames.includes(group.name)
                  return (
                    <tr key={group.name}>
                      <th scope="row">
                        <button
                          type="button"
                          className="production-progress__toggle"
                          aria-pressed={displayed}
                          aria-disabled={displayed && shown.length === 1}
                          onClick={() => toggleGroup(group.name)}
                        >
                          <span className="legend-swatch" aria-hidden="true" style={{ background: group.color }} />
                          <span className="production-progress__series-name">{group.name}</span>
                          {groups.length > 1 && (displayed
                            ? <Eye size={14} aria-hidden="true" />
                            : <EyeOff size={14} aria-hidden="true" />)}
                        </button>
                      </th>
                      <td className="num"><strong>{formatNumber(group.actual)}</strong> <span className="muted">/ {formatNumber(group.target)}</span></td>
                      <td className="num"><strong>{formatPercent(group.actual / group.target * 100)}</strong></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
