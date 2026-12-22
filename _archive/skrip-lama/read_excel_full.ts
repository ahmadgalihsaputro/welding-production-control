import XLSX from 'xlsx'
import { resolve } from 'node:path'

const workbookPath = resolve(process.cwd(), '../KOMPOSISI RB.G.xlsx')
const workbook = XLSX.readFile(workbookPath)

const sheet = workbook.Sheets['Komposisi']
const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })

console.log('=== FULL KOMPOSISI SHEET ===')
for (let i = 0; i < data.length; i++) {
  const row = data[i]
  const nonEmpty = row.filter(c => c !== '').length
  if (nonEmpty > 0) {
    console.log(`Row ${i}:`, row)
  }
}