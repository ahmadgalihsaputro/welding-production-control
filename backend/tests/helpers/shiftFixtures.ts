// Fixture shift minimal untuk test DB yang baru dimigrate (tanpa seed master).
// Nama wajib "Shift 1"/"Shift 2" karena resolver memetakan dari nama.
// Nilai jam mengikuti konfigurasi produksi; maxOvertimeMinutes mengikuti Stage 1
// (S1 200, S2 150), bukan nilai ShiftConfig produksi yang belum diselaraskan.

import { prisma } from '../../src/lib/prisma.js'

const SHIFTS = [
  {
    name: 'Shift 1',
    start: '07:30',
    end: '16:30',
    breakStart: '11:30',
    breakEnd: '12:30',
    workHours: 8,
    maxOvertimeMinutes: 200,
    active: true,
  },
  {
    name: 'Shift 2',
    start: '20:30',
    end: '04:30',
    breakStart: '00:30',
    breakEnd: '01:30',
    workHours: 7,
    maxOvertimeMinutes: 150,
    active: true,
  },
]

export async function ensureActiveShifts(): Promise<void> {
  for (const shift of SHIFTS) {
    await prisma.shiftConfig.upsert({
      where: { name: shift.name },
      update: { active: true },
      create: shift,
    })
  }
}
