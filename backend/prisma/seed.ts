import { PrismaClient, type QueueType } from '@prisma/client'
import bcrypt from 'bcryptjs'
import XLSX from 'xlsx'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const prisma = new PrismaClient()

const here = dirname(fileURLToPath(import.meta.url))
const workbookPath =
  [
    resolve(process.cwd(), '../KOMPOSISI RB.G.xlsx'),
    resolve(here, '../../KOMPOSISI RB.G.xlsx'),
  ].find((path) => existsSync(path)) ??
  (() => {
    throw new Error('KOMPOSISI RB.G.xlsx not found at the repository root.')
  })()

const LINE = 'Robot G'

interface SubAssemblyRow {
  process: string
  partNumber: string
  packaging: number | null
  maxStore: number | null
  cycleTime: number | null
  bolts: Array<{ partNumber: string; packaging: number | null }>
  pressParts: Array<{ partNumber: string; packaging: number | null }>
  boltLine: string
  pressLine: string
}

interface AssyBlock {
  model: string
  partNumber: string
  packaging: number | null
  maxStore: number | null
  cycleTime: number | null
  subAssemblies: SubAssemblyRow[]
  childParts: Array<{ partNumber: string; packaging: number | null; line: string }>
}

interface StockSeed {
  partNumber: string
  description: string
  category: 'Assy' | 'Sub Assy' | 'Press Part' | 'Bolt/Nut' | 'Child Part'
  packaging: number
  maxStore: number
  safetyStock: number
  store: number
  location: string
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function integer(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null
}

function positiveNumber(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function readComposition(): AssyBlock[] {
  const workbook = XLSX.readFile(workbookPath)
  const sheet = workbook.Sheets['Komposisi']
  if (!sheet) throw new Error('Sheet "Komposisi" is missing from KOMPOSISI RB.G.xlsx.')
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
  const blocks: AssyBlock[] = []

  let block: AssyBlock | null = null
  let sub: SubAssemblyRow | null = null

  // Kolom berdasarkan header row 4:
  // 0: Line Proses (Assy)
  // 1: Model
  // 2: Part Number Assy
  // 3: Standar Packaging (Assy)
  // 4: Max Store (Assy)
  // 5: (kosong)
  // 6: Line Proses (Sub Assy)
  // 7: Sub Assy
  // 8: Standar Packaging (Sub Assy)
  // 9: Max Store (Sub Assy)
  // 10: (kosong)
  // 11: Line Proses (Bolt/Nut)
  // 12: Part Number (Bolt/Nut)
  // 13: Standar Packaging (Bolt/Nut)
  // 14: (kosong)
  // 15: Line Proses (Press Part)
  // 16: Part Number (Press Part)
  // 17: Standar Packaging (Press Part)
  // 18: (kosong)
  // 19: Line Proses (Child Part/Sup)
  // 20: Part Number (Child Part/Sup)
  // 21: Standar Packaging (Child Part/Sup)

  for (let index = 5; index < rows.length; index += 1) { // data mulai row 5 (index 5)
    const row = rows[index] ?? []
    const assyLine = text(row[0])
    const assyModel = text(row[1])
    const assyPartNumber = text(row[2]).toUpperCase()
    const assyPackaging = integer(row[3])
    const assyMaxStore = integer(row[4])

    const subLine = text(row[6])
    const subPartNumber = text(row[7]).toUpperCase()
    const subPackaging = integer(row[8])
    const subMaxStore = integer(row[9])

    const boltLine = text(row[11])
    const boltPartNumber = text(row[12]).toUpperCase()
    const boltPackaging = integer(row[13])

    const pressLine = text(row[15])
    const pressPartNumber = text(row[16]).toUpperCase()
    const pressPackaging = integer(row[17])

    const childLine = text(row[19])
    const childPartNumber = text(row[20]).toUpperCase()
    const childPackaging = integer(row[21])

    // New Assy block detected
    if ((assyLine === 'RB.G' || !assyLine) && assyModel && assyPartNumber) {
      block = {
        model: assyModel,
        partNumber: assyPartNumber,
        packaging: assyPackaging,
        maxStore: assyMaxStore,
        cycleTime: positiveNumber(row[5]),
        subAssemblies: [],
        childParts: [],
      }
      blocks.push(block)
      sub = null
    }

    if (!block) continue

    // New Sub Assy
    if (subLine && subLine.toUpperCase() !== 'SUPPLIER' && subPartNumber) {
      sub = {
        process: subLine,
        partNumber: subPartNumber,
        packaging: subPackaging,
        maxStore: subMaxStore,
        cycleTime: positiveNumber(row[10]),
        bolts: [],
        pressParts: [],
        boltLine: boltLine,
        pressLine: pressLine,
      }
      block.subAssemblies.push(sub)
    }

    // Bolt/Nut - attach to currentSubAssy
    if (boltPartNumber && sub) {
      sub.bolts.push({ partNumber: boltPartNumber, packaging: boltPackaging })
    }

    // Press Part - attach to currentSubAssy
    if (pressPartNumber && sub) {
      sub.pressParts.push({ partNumber: pressPartNumber, packaging: pressPackaging })
    }

    // Child Part - attach to block
    if (childPartNumber) {
      block.childParts.push({ partNumber: childPartNumber, packaging: childPackaging, line: childLine })
    }
  }

  if (blocks.length === 0) {
    throw new Error('No Assy rows found in the "Komposisi" sheet.')
  }

  return blocks
}

function readShiftRows() {
  const workbook = XLSX.readFile(workbookPath)
  const sheet = workbook.Sheets['Jam Kerja']
  if (!sheet) return []
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
  const shifts: Array<{
    name: string
    start: string
    end: string
    breakStart: string
    breakEnd: string
    workHours: number
    maxOvertimeMinutes: number
  }> = []

  for (const row of rows) {
    const name = text(row[0])
    const hours = text(row[1])
    if (!/^SHIFT\s+\d+$/i.test(name) || !hours.includes('-')) continue
    const [start, end] = hours.split('-').map((value) => value.trim().replace('.', ':'))
    const [breakStart, breakEnd] = text(row[2])
      .split('-')
      .map((value) => value.trim().replace('.', ':'))
    const overtime = Number(row[6])
    shifts.push({
      name: name.replace(/^SHIFT\s+/i, 'Shift '),
      start,
      end,
      breakStart: breakStart || '',
      breakEnd: breakEnd || '',
      workHours: Number(row[5]) || 0,
      maxOvertimeMinutes: Number.isFinite(overtime) ? Math.round(overtime * 60) : 0,
    })
  }

  return shifts
}

const users = [
  {
    employeeId: 'AD001',
    username: 'admin',
    name: 'Ahmad Galih',
    email: 'ahmad.galih@wpc.local',
    role: 'admin' as const,
    roleLabel: 'Administrator',
    area: 'IT — Manufacturing System',
    line: 'All lines',
    initials: 'AG',
  },
  {
    employeeId: 'LD001',
    username: 'leader',
    name: 'Uuk Riyanto',
    email: 'uuk.riyanto@wpc.local',
    role: 'leader' as const,
    roleLabel: 'Leader Produksi',
    area: 'Welding — Robot G',
    line: 'Robot G',
    initials: 'UR',
  },
  {
    employeeId: 'OA001',
    username: 'operator.assy',
    name: 'Andri Setiawan',
    email: 'andri.setiawan@wpc.local',
    role: 'operator_assy' as const,
    roleLabel: 'Operator Assy',
    area: 'Welding — Assy Robot G',
    line: 'Robot G — Assy',
    initials: 'AS',
  },
  {
    employeeId: 'OS001',
    username: 'operator.subassy',
    name: 'Rizky Anu',
    email: 'rizky.anu@wpc.local',
    role: 'operator_sub_assy' as const,
    roleLabel: 'Operator Sub Assy',
    area: 'Welding — Sub Assy Robot G',
    line: 'Robot G — Sub Assy',
    initials: 'RA',
  },
  {
    employeeId: 'OB001',
    username: 'operator.both',
    name: 'Dedi Kurniawan',
    email: 'dedi.kurniawan@wpc.local',
    role: 'operator_both' as const,
    roleLabel: 'Operator Assy + Sub Assy',
    area: 'Welding — Robot G',
    line: 'Robot G — Assy + Sub Assy',
    initials: 'DK',
  },
  {
    employeeId: 'MG001',
    username: 'management',
    name: 'Puji Utomo',
    email: 'puji.utomo@wpc.local',
    role: 'management' as const,
    roleLabel: 'Management',
    area: 'Plant Management',
    line: 'All lines',
    initials: 'PU',
  },
]

const machines = [
  { code: 'LINE-ROBOT-G', name: 'Robot G', line: 'Robot G', processes: [], status: 'active' },
  { code: 'LINE-ROBOT-H', name: 'Robot H', line: 'Robot H', processes: [], status: 'active' },
  { code: 'LINE-ROBOT-A', name: 'Robot A', line: 'Robot A', processes: [], status: 'active' },
  { code: 'RB-G-WLD-ASSY', name: 'Robot G — Welding Assy', line: 'Robot G', processes: ['Assy Welding'], status: 'active' },
  { code: 'RB-G-WLD-SA', name: 'Robot G — Welding Sub Assy', line: 'Robot G', processes: ['Sub Assy Welding'], status: 'active' },
  { code: 'RB-G-PRS', name: 'Robot G — Press', line: 'Robot G', processes: ['Press Part'], status: 'active' },
  { code: 'CNC-01', name: 'CNC Machining 01', line: 'Robot G', processes: ['Child Part'], status: 'active' },
  { code: 'RB-H-WLD', name: 'Robot H — Welding', line: 'Robot H', processes: ['Assy Welding', 'Sub Assy Welding'], status: 'maintenance' },
  { code: 'QC-01', name: 'QC Inspection Station', line: 'Robot G', processes: ['Inspection'], status: 'active' },
]

const locations = [
  { code: 'R-G/A/01', name: 'Assy Store A', type: 'Store', line: 'Robot G', capacity: 500, status: 'active' },
  { code: 'R-G/A/02', name: 'Assy Store B', type: 'Store', line: 'Robot G', capacity: 300, status: 'active' },
  { code: 'R-G/SA/01', name: 'Sub Assy Store A', type: 'Store', line: 'Robot G', capacity: 800, status: 'active' },
  { code: 'R-G/SA/02', name: 'Sub Assy Store B', type: 'Store', line: 'Robot G', capacity: 600, status: 'active' },
  { code: 'R-G/SA/03', name: 'Sub Assy Store C', type: 'Store', line: 'Robot G', capacity: 600, status: 'active' },
  { code: 'R-G/BUF/01', name: 'Production Buffer', type: 'Buffer', line: 'Robot G', capacity: 200, status: 'active' },
  { code: 'R-G/EXT/01', name: 'External Material Area', type: 'External', line: 'Robot G', capacity: 1000, status: 'active' },
  { code: 'R-G/RET/01', name: 'Return Area', type: 'Return', line: 'Robot G', capacity: 150, status: 'active' },
  { code: 'R-G/P/01', name: 'Press Part Store', type: 'Store', line: 'Robot G', capacity: 500, status: 'active' },
  { code: 'R-G/C/01', name: 'Bolt/Nut Store', type: 'Store', line: 'Robot G', capacity: 500, status: 'active' },
]

const kanbanConfigs = [
  { type: 'Assy', prefix: 'KN-ASSY', format: '{prefix}-{date}-{seq}', fields: ['PN', 'Qty', 'Line', 'Shift'], template: 'A4-landscape', active: true },
  { type: 'Sub_Assy', prefix: 'KN-SA', format: '{prefix}-{date}-{seq}', fields: ['PN', 'Qty', 'Line', 'Shift'], template: 'A4-landscape', active: true },
  { type: 'External', prefix: 'KN-EXT', format: '{prefix}-{date}-{seq}', fields: ['PN', 'Qty', 'Supplier'], template: 'A4-portrait', active: false },
]

const devices = [
  { name: 'Tablet Assy Line 01', type: 'Tablet', location: 'Robot G - Area Assy', assignedTo: 'Andri Setiawan', status: 'online' },
  { name: 'Tablet Sub Assy 02', type: 'Tablet', location: 'Robot G - Sub Assy', assignedTo: 'Rizky Anu', status: 'online' },
  { name: 'Scanner Supplier 01', type: 'Scanner', model: 'Zebra DS2208', location: 'Material Supply', assignedTo: 'Area Supplier', status: 'online', connectionType: 'wireless', pairingCode: 'SCN-DEMO001' },
  { name: 'Printer Kanban Buffer', type: 'Printer', model: 'Zebra ZT230', location: 'Production Buffer', assignedTo: 'Leader Produksi', status: 'offline', connectionType: 'wired', isDefault: true },
]

const settings: Array<{ key: string; value: unknown }> = [
  {
    key: 'preferences',
    value: { language: 'id', timezone: 'Asia/Jakarta', dateFormat: 'DD/MM/YYYY', density: 'comfortable', autoRefreshSeconds: 60 },
  },
  {
    key: 'notifications',
    value: { assy: { low: true, high: true }, subAssy: { low: true, high: true }, criticalSafety: true },
  },
  {
    key: 'printing',
    value: { autoPrint: true, labelSize: '100x150', copies: 1, symbology: 'code128', dpi: '203' },
  },
  {
    key: 'backup',
    value: { automatic: true, schedule: '02:00', retentionDays: 30, lastBackupAt: null },
  },
]

function stockStatus(store: number, safetyStock: number, maxStore: number) {
  if (store <= 0) return 'empty' as const
  if (store <= safetyStock) return 'low' as const
  if (store >= maxStore) return 'full' as const
  return 'safe' as const
}

function buildMasterData(blocks: AssyBlock[]) {
  const parts = new Map<string, { partNumber: string; line: string; type: QueueType; process: string; models: Set<string>; packaging: number | null; maxStore: number | null; cycleTime: number | null }>()
  const stock = new Map<string, StockSeed>()
  const boms = new Map<string, Map<string, number>>()

  const mergeCycleTime = (partNumber: string, current: number | null, incoming: number | null) => {
    if (current !== null && incoming !== null && current !== incoming) {
      throw new Error(`Conflicting cycle times for part ${partNumber}: ${current} and ${incoming}.`)
    }
    return current ?? incoming
  }

  const addStock = (entry: StockSeed) => {
    const current = stock.get(entry.partNumber)
    if (!current || entry.maxStore > current.maxStore) stock.set(entry.partNumber, entry)
  }

  const addBom = (parent: string, component: string, quantity = 1) => {
    if (parent === component) return
    const components = boms.get(parent) ?? new Map<string, number>()
    components.set(component, quantity)
    boms.set(parent, components)
  }

  for (const block of blocks) {
    const existing = parts.get(block.partNumber)
    if (existing) {
      existing.models.add(block.model)
      existing.cycleTime = mergeCycleTime(block.partNumber, existing.cycleTime, block.cycleTime)
    } else {
      parts.set(block.partNumber, {
        partNumber: block.partNumber,
        line: LINE,
        type: 'Assy',
        process: 'RB.G',
        models: new Set([block.model]),
        packaging: block.packaging,
        maxStore: block.maxStore,
        cycleTime: block.cycleTime,
      })
    }

    const assyPackaging = block.packaging ?? 1
    const assyMaxStore = block.maxStore ?? assyPackaging * 4
    addStock({
      partNumber: block.partNumber,
      description: `Assy ${block.model}`,
      category: 'Assy',
      packaging: assyPackaging,
      maxStore: assyMaxStore,
      safetyStock: Math.max(assyPackaging, Math.ceil(assyMaxStore * 0.15)),
      store: Math.floor((assyMaxStore * 0.65) / assyPackaging) * assyPackaging,
      location: 'R-G/A/01',
    })

    for (const sub of block.subAssemblies) {
      for (const press of sub.pressParts) {
        if (sub.partNumber) addBom(sub.partNumber, press.partNumber)
        else addBom(block.partNumber, press.partNumber)
        addStock({
          partNumber: press.partNumber,
          description: `Press Part ${press.partNumber}`,
          category: 'Press Part',
          packaging: press.packaging ?? 1,
          maxStore: (press.packaging ?? 1) * 4,
          safetyStock: Math.max(1, Math.ceil((press.packaging ?? 1) * 0.5)),
          store: (press.packaging ?? 1) * 2,
          location: 'R-G/P/01',
        })
      }

      for (const bolt of sub.bolts) {
        if (!sub.partNumber) continue
        addBom(sub.partNumber, bolt.partNumber)
        addStock({
          partNumber: bolt.partNumber,
          description: `Bolt/Nut ${bolt.partNumber}`,
          category: 'Bolt/Nut',
          packaging: bolt.packaging ?? 1,
          maxStore: (bolt.packaging ?? 1) * 2,
          safetyStock: Math.max(1, Math.ceil((bolt.packaging ?? 1) * 0.2)),
          store: bolt.packaging ?? 1,
          location: 'R-G/C/01',
        })
        // Add to ProductionPart as Bolt type
        const boltType = bolt.partNumber.includes('NUT') || bolt.partNumber.includes('MU') ? 'Nut' : 'Bolt'
        const existingBolt = parts.get(bolt.partNumber)
        if (existingBolt) {
          existingBolt.models.add(block.model)
        } else {
          parts.set(bolt.partNumber, {
            partNumber: bolt.partNumber,
            line: LINE,
            type: boltType,
            process: sub.boltLine || 'RB.G',
            models: new Set([block.model]),
            packaging: bolt.packaging,
            maxStore: (bolt.packaging ?? 1) * 2,
            cycleTime: null,
          })
        }
      }

      // Press Parts - add to ProductionPart
      for (const press of sub.pressParts) {
        const existingPress = parts.get(press.partNumber)
        if (existingPress) {
          existingPress.models.add(block.model)
        } else {
          parts.set(press.partNumber, {
            partNumber: press.partNumber,
            line: LINE,
            type: 'Press_Part',
            process: sub.pressLine || 'RB.G',
            models: new Set([block.model]),
            packaging: press.packaging,
            maxStore: (press.packaging ?? 1) * 4,
            cycleTime: null,
          })
        }
      }

      if (!sub.partNumber) continue
      const subPackaging = sub.packaging ?? 1
      const subMaxStore = sub.maxStore ?? subPackaging * 4
      const existingSub = parts.get(sub.partNumber)
      if (existingSub) {
        existingSub.models.add(block.model)
        existingSub.cycleTime = mergeCycleTime(sub.partNumber, existingSub.cycleTime, sub.cycleTime)
      } else {
        parts.set(sub.partNumber, {
          partNumber: sub.partNumber,
          line: LINE,
          type: 'Sub_Assy',
          process: sub.process,
          models: new Set([block.model]),
          packaging: sub.packaging,
          maxStore: sub.maxStore,
          cycleTime: sub.cycleTime,
        })
      }
      addStock({
        partNumber: sub.partNumber,
        description: `Sub Assy ${sub.process}`,
        category: 'Sub Assy',
        packaging: subPackaging,
        maxStore: subMaxStore,
        safetyStock: Math.max(subPackaging, Math.ceil(subMaxStore * 0.15)),
        store: Math.floor((subMaxStore * 0.65) / subPackaging) * subPackaging,
        location: 'R-G/SA/01',
      })
      addBom(block.partNumber, sub.partNumber)
    }

    // Child Parts - add to ProductionPart
    for (const child of block.childParts) {
      addBom(block.partNumber, child.partNumber)
      addStock({
        partNumber: child.partNumber,
        description: `Child Part ${child.partNumber}`,
        category: 'Child Part',
        packaging: child.packaging ?? 1,
        maxStore: (child.packaging ?? 1) * 4,
        safetyStock: Math.max(1, Math.ceil((child.packaging ?? 1) * 0.5)),
        store: child.packaging ?? 1,
        location: 'R-G/EXT/01',
      })
      const existingChild = parts.get(child.partNumber)
      if (existingChild) {
        existingChild.models.add(block.model)
      } else {
        parts.set(child.partNumber, {
          partNumber: child.partNumber,
          line: LINE,
          type: 'Child_Part',
          process: child.line || 'RB.G',
          models: new Set([block.model]),
          packaging: child.packaging,
          maxStore: (child.packaging ?? 1) * 4,
          cycleTime: null,
        })
      }
    }
  }

  return { parts, stock, boms }
}

async function syncWorkbookMasterData(
  blocks: AssyBlock[],
  masterData: ReturnType<typeof buildMasterData>,
) {
  const { parts, stock, boms } = masterData
  if (parts.size === 0 || boms.size === 0) {
    throw new Error('Workbook contains no production parts or BOM components; refusing to sync.')
  }

  const bomRows = Array.from(boms.entries()).flatMap(([parentPartNumber, components]) =>
    Array.from(components.entries()).map(([componentPartNumber, quantityPerAssy]) => ({
      parentPartNumber,
      componentPartNumber,
      quantityPerAssy,
    })),
  )
  const shifts = readShiftRows()
  const models = Array.from(new Set(blocks.map((block) => block.model)))

  await prisma.$transaction(async (tx) => {
    // StockItem dulu: ProductionPart.partNumber sekarang FK ke StockItem.
    for (const part of stock.values()) {
      await tx.stockItem.upsert({
        where: { partNumber: part.partNumber },
        update: {
          description: part.description,
          category: part.category,
          packaging: part.packaging,
          maxStore: part.maxStore,
        },
        create: {
          partNumber: part.partNumber,
          description: part.description,
          category: part.category,
          packaging: part.packaging,
          maxStore: part.maxStore,
          safetyStock: part.safetyStock,
          store: part.store,
          buffer: 0,
          location: part.location,
          status: stockStatus(part.store, part.safetyStock, part.maxStore),
        },
      })
    }

    for (const part of parts.values()) {
      await tx.productionPart.upsert({
        where: { partNumber: part.partNumber },
        update: {
          line: part.line,
          type: part.type,
          process: part.process,
          models: Array.from(part.models),
          packaging: part.packaging,
          maxStore: part.maxStore,
          cycleTime: part.cycleTime,
        },
        create: {
          partNumber: part.partNumber,
          line: part.line,
          type: part.type,
          process: part.process,
          models: Array.from(part.models),
          packaging: part.packaging,
          maxStore: part.maxStore,
          cycleTime: part.cycleTime,
        },
      })
    }

    await tx.bomComponent.deleteMany({
      where: { parentPartNumber: { in: Array.from(parts.keys()) } },
    })
    await tx.bomComponent.createMany({ data: bomRows, skipDuplicates: true })

    for (const model of models) {
      await tx.productionModel.upsert({
        where: { code: model },
        update: { status: 'active' },
        create: { code: model, name: `Model ${model}`, status: 'active' },
      })
    }

    for (const shift of shifts) {
      await tx.shiftConfig.upsert({
        where: { name: shift.name },
        update: shift,
        create: shift,
      })
    }
  }, { timeout: 30000 })

  return bomRows
}

async function main() {
  const blocks = readComposition()
  const masterData = buildMasterData(blocks)
  const { parts, stock } = masterData

  if (process.argv.includes('--workbook-only')) {
    const bomRows = await syncWorkbookMasterData(blocks, masterData)
    console.log(
      `Workbook sync completed: ${blocks.length} Assy rows, ${parts.size} production parts, ${stock.size} stock items, ${bomRows.length} BOM rows.`,
    )
    return
  }

  const password = await bcrypt.hash('admin123', 10)

  for (const user of users) {
    const existing = await prisma.user.findFirst({
      where: { OR: [{ employeeId: user.employeeId }, { username: user.username }] },
    })
    const data = {
      employeeId: user.employeeId,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      roleLabel: user.roleLabel,
      area: user.area,
      line: user.line,
      initials: user.initials,
    }
    if (existing) {
      await prisma.user.update({ where: { id: existing.id }, data })
    } else {
      await prisma.user.create({ data: { ...data, password, status: 'active' } })
    }
  }

  const processes = Array.from(
    new Set(
      blocks.flatMap((block) =>
        block.subAssemblies.map((sub) => sub.process),
      ),
    ),
  ).sort()

  const workAreas = [
    { id: 'Robot G:Assy:RB.G', label: 'Robot G · Assy', line: LINE, type: 'Assy', process: 'RB.G' },
    ...processes.map((process) => ({
      id: `Robot G:Sub_Assy:${process}`,
      label: `Robot G · ${process}`,
      line: LINE,
      type: 'Sub_Assy',
      process,
    })),
  ]

  for (const area of workAreas) {
    await prisma.workArea.upsert({
      where: { id: area.id },
      update: { label: area.label, line: area.line, type: area.type, process: area.process },
      create: area,
    })
  }

  const assyAreas = workAreas.filter((area) => area.type === 'Assy')
  const subAssyAreas = workAreas.filter((area) => area.type === 'Sub_Assy')
  const assignments: Record<string, typeof workAreas> = {
    OA001: assyAreas,
    OS001: subAssyAreas,
    OB001: [...assyAreas, ...subAssyAreas],
  }

  for (const [employeeId, areas] of Object.entries(assignments)) {
    const user = await prisma.user.findUnique({ where: { employeeId } })
    if (!user) continue
    await prisma.userWorkArea.deleteMany({ where: { userId: user.id } })
    await prisma.userWorkArea.createMany({
      data: areas.map((area) => ({ userId: user.id, workAreaId: area.id })),
      skipDuplicates: true,
    })
  }

  const bomRows = await syncWorkbookMasterData(blocks, masterData)

  const assyParts = Array.from(parts.values()).filter((part) => part.type === 'Assy')
  const scheduleSlots = [
    { shift: 1, dueTime: '09:00' },
    { shift: 1, dueTime: '10:30' },
    { shift: 1, dueTime: '12:00' },
    { shift: 2, dueTime: '14:00' },
    { shift: 2, dueTime: '15:30' },
  ]
  for (const [index, part] of assyParts.entries()) {
    const slot = scheduleSlots[index % scheduleSlots.length]
    await prisma.scheduleItem.upsert({
      where: { id: `seed-schedule-${part.partNumber}` },
      update: {},
      create: {
        id: `seed-schedule-${part.partNumber}`,
        partNumber: part.partNumber,
        model: Array.from(part.models)[0] ?? '',
        target: (part.packaging ?? 1) * 4,
        actual: 0,
        status: 'waiting',
        shift: slot.shift,
        dueTime: slot.dueTime,
        line: part.line,
      },
    })
  }

  for (const machine of machines) {
    await prisma.machine.upsert({
      where: { code: machine.code },
      update: machine,
      create: machine,
    })
  }

  for (const location of locations) {
    await prisma.inventoryLocation.upsert({
      where: { code: location.code },
      update: location,
      create: location,
    })
  }

  for (const config of kanbanConfigs) {
    await prisma.kanbanConfig.upsert({
      where: { type: config.type },
      update: config,
      create: config,
    })
  }

  if ((await prisma.device.count()) === 0) {
    await prisma.device.createMany({ data: devices })
  }

  await prisma.appSetting.deleteMany({ where: { key: { in: ['integration', 'security'] } } })

  for (const setting of settings) {
    await prisma.appSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value as object },
      create: { key: setting.key, value: setting.value as object },
    })
  }

  for (const block of blocks) {
    const steps = [
      ...block.subAssemblies
        .filter((sub) => sub.partNumber)
        .map((sub, index) => ({
          step: index + 1,
          process: `Sub Assy ${sub.process} (${sub.partNumber})`,
          machine: 'RB-G-WLD-SA',
          cycle: 0,
          status: 'active',
        })),
      {
        step: block.subAssemblies.filter((sub) => sub.partNumber).length + 1,
        process: 'Welding Assy',
        machine: 'RB-G-WLD-ASSY',
        cycle: 0,
        status: 'active',
      },
      {
        step: block.subAssemblies.filter((sub) => sub.partNumber).length + 2,
        process: 'Inspection',
        machine: 'QC-01',
        cycle: 0,
        status: 'active',
      },
    ]

    await prisma.routing.upsert({
      where: {
        partNumber_model_version: {
          partNumber: block.partNumber,
          model: block.model,
          version: '1.0',
        },
      },
      update: { steps, effectiveDate: new Date().toISOString().slice(0, 10) },
      create: {
        partNumber: block.partNumber,
        model: block.model,
        version: '1.0',
        effectiveDate: new Date().toISOString().slice(0, 10),
        steps,
      },
    })
  }

  const today = new Date().toISOString().slice(0, 10)
  await prisma.materialRequest.deleteMany({
    where: { note: 'Permintaan contoh hasil seed' },
  })
  const seededRequests = blocks.slice(0, 5).map((block, index) => ({
    code: `MR-${today.replaceAll('-', '')}-${String(index + 1).padStart(2, '0')}`,
    kind: 'request',
    partNumber: block.partNumber,
    boxes: 2,
    pcsPerBox: block.packaging ?? 1,
    destination: 'Line Assy',
    requester: 'Andri Setiawan',
    note: 'Permintaan contoh hasil seed',
  }))
  for (const request of seededRequests) {
    await prisma.materialRequest.create({ data: request })
  }

  const seedAudit = await prisma.auditLog.findFirst({ where: { title: 'Database WPC di-seed' } })
  if (!seedAudit) {
    await prisma.auditLog.create({
      data: {
        title: 'Database WPC di-seed',
        detail: `${parts.size} production part · ${stock.size} stock item · ${bomRows.length} komponen BOM`,
        type: 'system',
      },
    })
  }

  console.log(
    `Seed completed: ${blocks.length} model assy, ${parts.size} production parts, ${stock.size} stock items, ${bomRows.length} BOM rows.`,
  )
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
