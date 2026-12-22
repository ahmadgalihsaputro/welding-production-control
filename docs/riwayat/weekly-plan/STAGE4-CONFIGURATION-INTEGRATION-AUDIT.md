# Stage 4 Configuration Source-of-Truth Audit

**Tanggal:** 2026-12-15  
**Sifat:** READ-ONLY VERIFICATION  

## 1. Ringkasan Temuan

Audit ini memverifikasi apakah Stage 4 production planning engine membaca konfigurasi dari sumber yang benar (database ProductionPart, ShiftConfig, ProductionCalendar) atau menggunakan nilai yang sudah ditetapkan (hardcoded).

**Status Utama:** ADA GANGGUAN — Beberapa konfigurasi tidak dibaca dari database sumber kebenaran.

---

## 2. Pemetaan Sumber Konfigurasi

| Komponen | Sumber yang Diharapkan | Status |
|----------|------------------------|--------|
| Production Calendar | `AppSetting` key `'production-calendar'` | ❌ **HARD CODED** |
| Shift Capacity (S1/S2) | `ShiftConfig` table | ❌ **HARD CODED** |
| Active Shifts | `ShiftConfig` table `active` field | ❌ **HARD CODED** |
| Cycle Time | `ProductionPart.cycleTime` | ✅ OK |

---

## 3. Detail Temuan

### 3.1 Production Calendar — HARDCODED

**Lokasi File:**  
- `backend/src/services/productionPlanning.service.ts` lines 124-128
- `backend/src/lib/productionCalendar.ts` lines 20-23, 74-77

**Masalah:**  
Fungsi `calculatePlanProduction()` tidak memanggil `getCalendar()` atau `loadProductionCalendar()`. Nilai kalender secara hard-coded:

```typescript
// productionPlanning.service.ts:124-128
const { dailyAllocations, weeklySummary } = computePlanAllocations(planningLines, {
  activeShift,
  workdays: [1, 2, 3, 4, 5, 6],  // HARDCODED - should load from calendar
  holidays: [],                    // HARDCODED - should load from calendar
})
```

**Sumber yang Benar:**  
Kalender produksi disimpan di `AppSetting` dengan key `'production-calendar'` dan dapat dibaca melalui:
- `loadProductionCalendar()` di `productionCalendar.ts` (line 74-77)
- Endpoint `GET /settings/production-calendar`

**Dampak:**  
- Working overrides tidak dipakai dalam perencanaan
- Hari libur tidak dipertimbangkan
- Kalender yang dikonfigurasi di UI tidak berpengaruh pada hasil perencanaan

---

### 3.2 Shift Capacity — HARDCODED

**Lokasi File:**  
- `backend/src/lib/productionPlanningCore.ts` lines 24-26
- `backend/src/services/productionPlanning.service.ts` lines 67-72

**Masalah:**  
Kapasitas shift sudah ditetapkan secara static:

```typescript
// productionPlanningCore.ts:24-26
export const SHIFT_CAPACITY_S1 = { NORMAL: 480, OVERTIME: 200, MAX: 680 }
export const SHIFT_CAPACITY_S2 = { NORMAL: 420, OVERTIME: 150, MAX: 570 }
```

**Schema ShiftConfig yang Tersedia:**  
```prisma
model ShiftConfig {
  id                 String   @id @default(cuid())
  name               String   @unique
  start              String
  end                String
  breakStart         String
  breakEnd           String
  workHours          Float    @default(0)
  maxOvertimeMinutes Int      @default(0)
  operatorCount      Int      @default(0)
  active             Boolean  @default(true)
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt
}
```

**Field yang Tidak Digunakan:**  
- `workHours` — tidak ada yang menghitung kapasitas normal dari ini  
- `maxOvertimeMinutes` — tidak ada yang menghitung kapasitas overtime dari ini

**Dampak:**  
- Jika operator berubah menjadi 2 orang, kapasitas tidak otomatis naik  
- Jika jam kerja berubah (misal 8→10 jam), perencanaan tetap pakai 8 jam  
- Data di tabel ShiftConfig tidak relevan untuk perhitungan Stage 4

---

### 3.3 Active Shift Configuration — HARDCODED

**Lokasi File:**  
- `backend/src/services/productionPlanning.service.ts` lines 67-72

**Masalah:**  
Fungsi `getActiveShift()` mengembalikan nilai tetap:

```typescript
// productionPlanning.service.ts:67-72
function getActiveShift(): ActiveShiftConfig {
  return { s1Active: true, s2Active: true }
}
```

**Sumber yang Benar:**  
`ShiftConfig.active` — field boolean untuk mengaktifkan/matiin shift.

**Dampak:**  
- Tidak ada cara untuk menonaktifkan satu shift tanpa mengubah business rules  
- Jika hanya satu shift aktif (misal hari libur), perencanaan tetap menggunakan kedua shift

---

### 3.4 Operational Ready Logic — INCOMPLETE

**Lokasi File:**  
- `backend/src/routes/weeklyPlan.ts` lines 351-356

**Masalah:**  
Logic `operationalReady` hanya memeriksa `masterDataIssues`:

```typescript
// weeklyPlan.ts:351-356
const operationalReady =
  weeklySummary.daysWithMasterDataMissing === 0 &&
  dailyAllocations.every((a) => a.masterDataIssues.length === 0)
```

**Tidak Memeriksa:**  
- ✅ Kalender sudah dikonfigurasi (`source === 'configured'`)  
- ✅ Semua shift sudah dikonfigurasi (`active: true`)  
- ✅ Working overrides sudah ada jika diperlukan  

**Dampak:**  
Sistem menyebutkan "operational ready" meskipun kalender belum dikonfigurasi.

---

## 4. Verifikasi Database (Read-Only)

Schema ShiftConfig tidak memiliki field untuk:
- `capacityNormalMinutes` — harus dihitung dari `workHours × operatorCount`
- `capacityOvertimeMinutes` — harus dihitung dari `maxOvertimeMinutes × operatorCount`
- `normalMinutes` — tidak ada
- `overtimeMinutes` — tidak ada

Keempatnya tidak ada di tabel, sehingga tidak mungkin dibaca.

---

## 5. Rekomendasi Perbaikan

### 5.1 Update `calculatePlanProduction()`

```typescript
const calendar = await loadProductionCalendar()
const activeShift = getActiveShiftFromDB()

const { dailyAllocations, weeklySummary } = computePlanAllocations(planningLines, {
  activeShift,
  workdays: calendar.workdays,
  holidays: calendar.holidays,
  workingOverrides: calendar.workingOverrides,
})
```

### 5.2 Tambahkan function `getActiveShiftFromDB()`

```typescript
async function getActiveShiftFromDB(): Promise<ActiveShiftConfig> {
  const shifts = await prisma.shiftConfig.findMany({
    where: { active: true },
    select: { name: true, active: true }
  })
  const s1Active = shifts.some(s => shiftNumberFromName(s.name) === 1 && s.active)
  const s2Active = shifts.some(s => shiftNumberFromName(s.name) === 2 && s.active)
  return { s1Active, s2Active }
}
```

### 5.3 Tambahkan function `getShiftCapacity()`

```typescript
function getShiftCapacity(): { s1: Capacity, s2: Capacity } {
  // Normal = workHours × 60 × operatorCount
  // Overtime = maxOvertimeMinutes × operatorCount
  // MAX = Normal + Overtime
}
```

### 5.4 Update operationalReady Check

```typescript
const operationalReady =
  weeklySummary.daysWithMasterDataMissing === 0 &&
  dailyAllocations.every((a) => a.masterDataIssues.length === 0) &&
  calendar.source === 'configured' &&
  // plus shift config check
```

---

## 6. Daftar Pemeriksaan (Checklist)

| No | Verifikasi | Status |
|----|------------|--------|
| 1 | `calculatePlanProduction` memanggil `loadProductionCalendar()` | ❌ Tidak |
| 2 | Kalender (workdays/holidays) dicek ke database | ❌ Hardcoded |
| 3 | Working overrides dipakai dalam calculation | ❌ Tidak |
| 4 | Shift capacity dibaca dari ShiftConfig.workHours | ❌ Hardcoded |
| 5 | Shift capacity dibaca dari ShiftConfig.maxOvertimeMinutes | ❌ Hardcoded |
| 6 | Active shift config dibaca dari ShiftConfig.active | ❌ Hardcoded |
| 7 | Operational ready mengecek kalender konfigurasi | ❌ Tidak |

---

## 7. Penyimpanan untuk Stage 5

Temuan ini menjadi dasar utama untuk perbaikan Stage 5. Semua konfigurasi harus:

1. **Production Calendar** — sudah ada endpoint `GET/PUT /settings/production-calendar`
2. **Shift Configuration** — sudah ada di tabel ShiftConfig, tapi tidak digunakan engine
3. **Operational Ready** — perlu tambahan check untuk memastikan semua konfigurasi sudah ada

---

## 8. Lampiran

### File yang Diperiksa

| File | Referensi Baris |
|------|-----------------|
| `backend/src/services/productionPlanning.service.ts` | 67-72, 124-128 |
| `backend/src/lib/productionPlanningCore.ts` | 24-26, 224 |
| `backend/src/lib/productionCalendar.ts` | 20-23, 74-77 |
| `backend/src/routes/weeklyPlan.ts` | 351-356 |
| `backend/src/routes/settings.ts` | 385-431 |
| `backend/prisma/schema.prisma` | ShiftConfig (587-600), AppSetting (654-658) |
| `backend/src/lib/kanbanAllocation.ts` | 65-68 |

### Cycle Time yang Diverifikasi (Semua PROVISIONAL)

| Part Number | Cycle Time |
|-------------|------------|
| 5220AU50 | 57 detik |
| 5220BA42 | 62 detik |
| 75110B000P | 68 detik |
| 75110C000P | 74 detik |
| 75114W000P | 81 detik |

Cycle time sudah benar (dibaca dari ProductionPart.cycleTime).

---

**Dokumen Ini:** Read-only audit. Tidak ada perubahan pada code, schema, atau database.