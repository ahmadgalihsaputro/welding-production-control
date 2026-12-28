import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { SearchInput } from '../../components/ui/SearchInput'
import { formatDateIndo, formatNumber } from '../../lib/utils'
import type { ShiftLineGroup, WeeklyShiftView } from '../../lib/partShiftView'
import type { WeeklyPlanEligibleOperatorsResponse } from '../../lib/weeklyPlanApi'
import type { WeeklyPlanProgressResponse } from '../../lib/weeklyPlanProgressView'
import {
  formatProgressPercent,
  findProgressRow,
} from '../../lib/weeklyPlanProgressView'

interface WeeklyPlanShiftCardsProps {
  view: WeeklyShiftView
  showEligibleOperators: boolean
  eligibleOperators: WeeklyPlanEligibleOperatorsResponse | null
  eligibleOperatorsLoading: boolean
  eligibleOperatorsError: string
  progress?: WeeklyPlanProgressResponse
  onLoadEligibleOperators: () => void
}

function formatHours(minutes: number | null): string {
  if (minutes === null) return '—'
  return `${(minutes / 60).toLocaleString('id-ID', { maximumFractionDigits: 2 })} jam`
}

function getRowProgress(
  progress: WeeklyPlanProgressResponse | undefined,
  productionDate: string,
  shift: 1 | 2,
  lineName: string,
  partNumber: string,
) {
  if (!progress?.rows) return null
  return findProgressRow(progress.rows, productionDate, shift, lineName, partNumber)
}

export function formatShiftTabDate(date: string): string {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number)
  const weekday = new Date(year, month - 1, day).toLocaleDateString('id-ID', { weekday: 'short' })
  return `${weekday} ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`
}

export function WeeklyPlanShiftCards(props: WeeklyPlanShiftCardsProps) {
  return (
    <div className="weekly-plan-shift-grid">
      <ShiftCard shift={1} {...props} />
      <ShiftCard shift={2} {...props} />
    </div>
  )
}

function ShiftCard({
  shift,
  view,
  showEligibleOperators,
  eligibleOperators,
  eligibleOperatorsLoading,
  eligibleOperatorsError,
  progress,
  onLoadEligibleOperators,
  ...props
}: WeeklyPlanShiftCardsProps & { shift: 1 | 2 }) {
  const [selectedDate, setSelectedDate] = useState(view.dates[0] ?? '')
  const [search, setSearch] = useState('')
  const tabs = useRef<Array<HTMLButtonElement | null>>([])
  const activeDate = view.dates.includes(selectedDate) ? selectedDate : view.dates[0] ?? ''
  const activeIndex = view.dates.indexOf(activeDate)
  const tabId = (index: number) => `weekly-plan-shift-${shift}-tab-${index}`
  const panelId = `weekly-plan-shift-${shift}-panel`
  const groups = activeDate ? view.groupsByShift[shift][activeDate] ?? [] : []
  const query = search.trim().toLowerCase()
  const filteredGroups: ShiftLineGroup[] = groups.flatMap((line) => {
    if (!query || line.lineName.toLowerCase().includes(query)) return [line]
    const rows = line.rows.filter((row) => row.partNumber.toLowerCase().includes(query))
    return rows.length > 0 ? [{ ...line, rows }] : []
  })

  useEffect(() => {
    if (!view.dates.includes(selectedDate)) setSelectedDate(view.dates[0] ?? '')
  }, [view.dates, selectedDate])

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (view.dates.length === 0) return
    let nextIndex: number | undefined
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % view.dates.length
    if (event.key === 'ArrowLeft') nextIndex = (index + view.dates.length - 1) % view.dates.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = view.dates.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    setSelectedDate(view.dates[nextIndex])
    tabs.current[nextIndex]?.focus()
    tabs.current[nextIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function emptyMessage() {
    if (view.source === 'none') return 'Belum dihitung'
    if (view.dates.length === 0) return 'Belum ada tanggal alokasi'
    if (view.nonWorkingDates.includes(activeDate)) return 'Hari non-kerja'
    if (groups.length === 0) {
      return view.source === 'saved'
        ? 'Rincian shift historis tidak tersedia'
        : 'Tidak ada alokasi di shift ini'
    }
    return 'Tidak ada hasil pencarian'
  }

  return (
    <section className="card weekly-plan-shift-card" aria-labelledby={`weekly-plan-shift-${shift}-heading`}>
      <header className="weekly-plan-shift-card__header">
        <h3 id={`weekly-plan-shift-${shift}-heading`}>Shift {shift}</h3>
        {progress && !progress.released && (
          <p className="cell-sub" role="status">Belum dirilis — progress Kanban belum tersedia.</p>
        )}
      </header>

      {view.dates.length === 0 ? (
        <p className="weekly-plan-shift-empty" role="status">{emptyMessage()}</p>
      ) : (
        <>
          <div className="weekly-plan-shift-dates" role="tablist" aria-label={`Tanggal Shift ${shift}`}>
            {view.dates.map((date, index) => (
              <button
                key={date}
                ref={(element) => { tabs.current[index] = element }}
                id={tabId(index)}
                type="button"
                role="tab"
                aria-selected={activeDate === date}
                tabIndex={activeDate === date ? 0 : -1}
                className="weekly-plan-shift-date"
                aria-label={formatDateIndo(date)}
                onClick={() => setSelectedDate(date)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {formatShiftTabDate(date)}
              </button>
            ))}
          </div>

          <div id={panelId} role="tabpanel" aria-labelledby={tabId(activeIndex)}>
            <div className="weekly-plan-shift-search">
              <label htmlFor={`weekly-plan-shift-${shift}-search`}>Cari PN atau line</label>
              <SearchInput
                id={`weekly-plan-shift-${shift}-search`}
                value={search}
                onChange={setSearch}
                placeholder="Cari PN atau line"
              />
            </div>

            {groups.length === 0 || filteredGroups.length === 0 ? (
              <p className="weekly-plan-shift-empty" role="status">{emptyMessage()}</p>
            ) : (
              <div
                className="table-wrap weekly-plan-shift-table-wrap"
                role="region"
                aria-label={`Alokasi Shift ${shift} tanggal ${formatDateIndo(activeDate)}`}
                tabIndex={0}
              >
                <table className="data-table weekly-plan-shift-table">
                  <caption>Alokasi Shift {shift} · {formatDateIndo(activeDate)}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Part Number</th>
                      <th scope="col">Pcs</th>
                      <th scope="col">Kanban</th>
                      <th scope="col">Kanban tercetak</th>
                      <th scope="col">%</th>
                      <th scope="col">Sisa</th>
                      <th scope="col">Total jam</th>
                    </tr>
                  </thead>
                  {filteredGroups.map((line) => {
                    let plannedUnits = 0
                    let printedUnits = 0
                    let remainingUnits = 0
                    let hasLineProgress = false
                    for (const row of line.rows) {
                      const rowProgress = getRowProgress(
                        progress, activeDate, shift, line.lineName, row.partNumber,
                      )
                      if (!rowProgress) continue
                      hasLineProgress = true
                      plannedUnits += rowProgress.plannedUnits
                      printedUnits += rowProgress.printedUnits
                      remainingUnits += rowProgress.remainingUnits
                    }
                    const linePercent = plannedUnits > 0
                      ? Math.round((printedUnits / plannedUnits) * 100)
                      : null
                    return (
                      <tbody key={line.lineName}>
                        <tr className="weekly-plan-shift-table__group">
                          <th scope="rowgroup">{line.lineName}</th>
                          <td colSpan={2}>Subtotal line</td>
                          <td>
                            {hasLineProgress
                              ? `${formatNumber(printedUnits)} / ${formatNumber(plannedUnits)}`
                              : '—'}
                          </td>
                          <td>{hasLineProgress ? formatProgressPercent(linePercent) : '—'}</td>
                          <td>{hasLineProgress ? formatNumber(remainingUnits) : '—'}</td>
                          <td>{formatHours(line.totalMinutes)}</td>
                        </tr>
                        {line.rows.map((row) => {
                          const rowProgress = getRowProgress(
                            progress, activeDate, shift, line.lineName, row.partNumber,
                          )
                          return (
                            <tr key={row.partNumber}>
                              <th scope="row">
                                {row.partNumber}
                                {showEligibleOperators && line.lineName === 'Robot G' && (
                                  <details
                                    className="weekly-plan-user-skill"
                                    onToggle={(event) => {
                                      if (event.currentTarget.open) onLoadEligibleOperators()
                                    }}
                                  >
                                    <summary>User Skill</summary>
                                    <div className="weekly-plan-user-skill__content">
                                      <p className="cell-sub">
                                        Kualifikasi saja, bukan jadwal tugas atau kapasitas.
                                      </p>
                                      {eligibleOperatorsLoading && (
                                        <p role="status">Memuat User Skill…</p>
                                      )}
                                      {!eligibleOperatorsLoading && eligibleOperatorsError && (
                                        <div>
                                          <p role="alert">{eligibleOperatorsError}</p>
                                          <button type="button" onClick={onLoadEligibleOperators}>
                                            Coba lagi
                                          </button>
                                        </div>
                                      )}
                                      {!eligibleOperatorsLoading && !eligibleOperatorsError && eligibleOperators && (
                                        eligibleOperators.items.find((item) =>
                                          item.partNumber === row.partNumber)?.operators.length
                                          ? (
                                            <ul>
                                              {eligibleOperators.items
                                                .find((item) => item.partNumber === row.partNumber)
                                                ?.operators.map((operator) => (
                                                  <li key={operator.id}>{operator.name}</li>
                                                ))}
                                            </ul>
                                          )
                                          : <p>Belum ada User Skill untuk PN ini</p>
                                      )}
                                    </div>
                                  </details>
                                )}
                              </th>
                              <td>{formatNumber(row.pcs)}</td>
                              <td>{formatNumber(row.unitCount)}</td>
                              <td>
                                {rowProgress
                                  ? `${formatNumber(rowProgress.printedUnits)} / ${formatNumber(rowProgress.plannedUnits)}`
                                  : '—'}
                              </td>
                              <td>{rowProgress ? formatProgressPercent(rowProgress.percent) : '—'}</td>
                              <td>{rowProgress ? formatNumber(rowProgress.remainingUnits) : '—'}</td>
                              <td>{formatHours(row.totalMinutes)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    )
                  })}
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}
