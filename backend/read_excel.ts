import XLSX from 'xlsx'
import { resolve } from 'node:path'

const workbookPath = resolve(process.cwd(), '../KOMPOSISI RB.G.xlsx')
const workbook = XLSX.readFile(workbookPath)

console.log('Sheet names:', workbook.SheetNames)

for (const sheetName of workbook.SheetNames) {
  console.log(`\n=== Sheet: ${sheetName} ===`)
  const sheet = workbook.Sheets[sheetName]
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  console.log('Rows:', data.length)
  if (data.length > 0) {
    console.log('Headers:', data[0])
    for (let i = 1; i < Math.min(data.length, 15); i++) {
      console.log(`Row ${i}:`, data[i])
    }
  }
}