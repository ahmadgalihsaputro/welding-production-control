import { OFFICIAL_SHIFT_WINDOWS, shiftForJakartaClock } from '../../shared/collectShift.js'
import { shiftDateKey } from '../../shared/productionCalendar.js'
import { jakartaDateKey } from '../../shared/userShift.js'

const hourMs = 60 * 60 * 1000
export const productionProgressHours = 24

export function productionProgressWindow(now: Date) {
  const today = jakartaDateKey(now)
  const startTime = OFFICIAL_SHIFT_WINDOWS[1].start
  const todayStart = new Date(`${today}T${startTime}:00+07:00`)
  const productionDate = now < todayStart ? shiftDateKey(today, -1) : today
  return {
    productionDate,
    start: new Date(`${productionDate}T${startTime}:00+07:00`),
    shift: shiftForJakartaClock(now),
  }
}

interface ScheduledItem {
  id: string
  partNumber: string
  line: string | null
  taken: number
}

export function summarizeProductionProgress(
  items: ScheduledItem[],
  jobs: { id: string; queueItemId: string }[],
  ledger: { reference: string; qty: number; time: Date }[],
  start: Date,
  now: Date,
  groupBy: 'line' | 'partNumber',
) {
  const startMs = start.getTime()
  const lastHour = Math.min(productionProgressHours, Math.max(0, Math.ceil((now.getTime() - startMs) / hourMs)))
  const targetGroups = new Map<string, { target: number; quantities: number[] }>()
  const itemGroups = new Map<string, string>()
  for (const item of items) {
    const name = item[groupBy]
    if (!name || item.taken <= 0) continue
    const group = targetGroups.get(name) ?? { target: 0, quantities: Array<number>(lastHour + 1).fill(0) }
    group.target += item.taken
    targetGroups.set(name, group)
    itemGroups.set(item.id, name)
  }

  const printedItems = new Map(jobs.map((job) => [`PRINT:${job.id}`, job.queueItemId]))
  for (const entry of ledger) {
    const itemId = entry.reference.startsWith('PRINT-RECOVER:')
      ? entry.reference.split(':')[1]
      : printedItems.get(entry.reference)
    const name = itemId && itemGroups.get(itemId)
    if (!name || entry.qty <= 0 || entry.time > now) continue

    const hour = Math.min(lastHour, Math.max(0, Math.ceil((entry.time.getTime() - startMs) / hourMs)))
    targetGroups.get(name)!.quantities[hour] += entry.qty
  }

  return Array.from(targetGroups, ([name, group]) => {
    let actual = 0
    const values = group.quantities.map((quantity) => {
      actual += quantity
      return actual / group.target * 100
    })
    return { name, actual, target: group.target, values }
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export interface StockStoreSource {
  partNumber: string
  category: string
  store: number
  maxStore: number
  line: string | null
}

export interface StockStorePoint {
  name: string
  actual: number
  max: number
  over: boolean
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10
}

export function summarizeStockStore(
  items: StockStoreSource[],
  category: 'Assy' | 'Sub Assy',
  line?: string,
): StockStorePoint[] {
  const matching = items.filter((item) =>
    item.category === category && (!line || item.line === line))
  if (line) {
    return matching.map((item) => ({
      name: item.partNumber,
      actual: item.store,
      max: item.maxStore,
      over: item.maxStore > 0 && item.store > item.maxStore,
    })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  }
  const groups = new Map<string, StockStoreSource[]>()
  for (const item of matching) {
    if (!item.line) continue
    const group = groups.get(item.line) ?? []
    group.push(item)
    groups.set(item.line, group)
  }
  return Array.from(groups, ([name, group]) => {
    const actual = average(group.map((item) => item.store))
    const max = average(group.map((item) => item.maxStore))
    return { name, actual, max, over: max > 0 && actual > max }
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}
