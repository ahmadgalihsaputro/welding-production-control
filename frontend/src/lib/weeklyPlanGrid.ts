export type CollectValues = Record<string, string>

export function applyCollectPaste<T extends { values: CollectValues }>(
  rows: T[], visibleIndices: number[], dates: string[],
  cells: { row: number; column: number; value: string }[],
): T[] {
  const next = [...rows]
  const updates = new Map<number, CollectValues>()
  for (const cell of cells) {
    const index = visibleIndices[cell.row]
    if (index === undefined || !dates[cell.column]) throw new Error('Paste range is outside the grid.')
    const values = updates.get(index) ?? { ...next[index].values }
    values[dates[cell.column]] = cell.value
    updates.set(index, values)
  }
  for (const [index, values] of updates) next[index] = { ...next[index], values }
  return next
}

export function filterCollectRows<T extends { partNumber: string; line: string; values: CollectValues }>(
  rows: T[],
  search: string,
  line: string,
  state: 'all' | 'filled' | 'missing',
): T[] {
  const needle = search.trim().toLowerCase()
  return rows.filter((row) =>
    (!needle || row.partNumber.toLowerCase().includes(needle))
    && (line === 'all' || row.line === line)
    && (state === 'all' || (state === 'filled'
      ? Object.values(row.values).length > 0 && Object.values(row.values).every((value) => value !== '')
      : Object.values(row.values).some((value) => value === '')))
  )
}

export function fillBlankCollectCells<T extends { partNumber: string; values: CollectValues }>(
  rows: T[],
  selected: Set<string>,
  dates: string[],
): T[] {
  return rows.map((row) => selected.has(row.partNumber)
    ? { ...row, values: { ...row.values, ...Object.fromEntries(dates.map((date) => [date, row.values[date] || '0'])) } }
    : row)
}

export function nextCollectCell(
  key: string, row: number, column: number, rowCount: number, columnCount: number, shiftKey = false,
): { row: number; column: number } | null {
  if (key !== 'Enter' || columnCount < 1) return null
  const next = row * columnCount + column + (shiftKey ? -1 : 1)
  return next >= 0 && next < rowCount * columnCount
    ? { row: Math.floor(next / columnCount), column: next % columnCount }
    : null
}

export function normalizeCollectInput(value: string): string {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  if (!/^\d+$/.test(trimmed)) return value
  return String(Number(trimmed))
}

export function hasCompleteCollectValues(rows: CollectValues[], dates: string[]): boolean {
  return rows.length > 0 && rows.every((row) => dates.every((date) => {
    const value = row[date]
    return typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
  }))
}

export function validateCollectPaste(
  text: string,
  startRow: number,
  startColumn: number,
  rowCount: number,
  columnCount: number,
): { row: number; column: number; value: string }[] {
  if (![startRow, startColumn, rowCount, columnCount].every(Number.isInteger)
    || startRow < 0 || startColumn < 0 || rowCount < 1 || columnCount < 1) {
    throw new Error('Paste range is outside the grid.')
  }

  const source = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = source.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const cells = lines.map((line) => line.split('\t'))
  if (cells.length === 0 || cells.some((line) => line.length !== cells[0].length)) {
    throw new Error('Paste data must be rectangular.')
  }
  if (cells.some((line) => line.length === 0)
    || startRow + cells.length > rowCount
    || startColumn + cells[0].length > columnCount) {
    throw new Error('Paste range is outside the grid.')
  }

  const result: { row: number; column: number; value: string }[] = []
  for (const [rowIndex, line] of cells.entries()) {
    for (const [columnIndex, cell] of line.entries()) {
      const trimmed = cell.trim()
      if (trimmed !== '' && (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed)))) {
        throw new Error('Paste values must be blank or non-negative integers.')
      }
      result.push({
        row: startRow + rowIndex,
        column: startColumn + columnIndex,
        value: trimmed === '' ? '' : String(Number(trimmed)),
      })
    }
  }
  return result
}

export function reconcileCollectDates(
  previousDates: string[],
  nextDates: string[],
  values: CollectValues,
): { values: CollectValues; removedEnteredDates: string[] } {
  const nextDateSet = new Set(nextDates)
  return {
    values: Object.fromEntries(nextDates.map((date) => [date, previousDates.includes(date) ? values[date] ?? '' : ''])),
    removedEnteredDates: previousDates.filter((date) => !nextDateSet.has(date) && values[date] !== undefined && values[date] !== ''),
  }
}

export function togglePageSelection(
  selected: Set<string>,
  pageIds: string[],
  checked: boolean,
): Set<string> {
  const next = new Set(selected)
  for (const id of pageIds) {
    if (checked) next.add(id)
    else next.delete(id)
  }
  return next
}
