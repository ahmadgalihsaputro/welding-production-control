# Stage 4 — Rencana Integrasi Production UI

Tanggal: 2026-12-12 (desain), diperbarui 2026-12-16 (integrasi approval/release)
Status: **FASE 1-7 SELESAI + UI approval/release terintegrasi API backend** (browser QA mock 181/181, unit frontend 268/268, typecheck + build lulus). Implementasi hanya frontend; backend, schema, migration, `.env`, dan database tidak diubah. Perubahan integrasi 2026-12-16 belum di-commit, tanpa push. Demo tetap di port terpisah dengan guard
`WPC_STAGE4_DEMO=1`.

Dasar desain:

- Demo UI: [STAGE4-DEMO-SAMPLE.md](./STAGE4-DEMO-SAMPLE.md) (sudah lolos browser
  acceptance test; invarian `plannedQtyPcs = S1 + S2` dan
  `demand = allocated + backlog` terverifikasi).
- Readiness: [STAGE4-READINESS-AUDIT.md](./STAGE4-READINESS-AUDIT.md) —
  Stage 4 **NO-GO operasional**.
- Semantik: [STAGE4-PLANNED-QTY-SEMANTICS.md](./STAGE4-PLANNED-QTY-SEMANTICS.md),
  [STAGE4-PLANNED-QTY-VERIFICATION.md](./STAGE4-PLANNED-QTY-VERIFICATION.md) —
  PQ-01 Opsi C dan PQ-02 Opsi A sudah disetujui dan diimplementasi.
- Keputusan: [STAGE4-USER-DECISIONS.md](./STAGE4-USER-DECISIONS.md).

---

## 1. Struktur halaman dan komponen

### 1.1 Navigasi dan route

Group navigasi **Weekly Production Plan** (`frontend/src/data/navigation.ts`,
section admin, roles `['admin']`) bertambah satu item:

| Route | Halaman | Status |
|---|---|---|
| `/production/weekly-plan` | Daftar periode & status plan | **Sudah ada** (Stage 3) — diperluas aksi "Detail" |
| `/production/weekly-plan/create` | Create plan | **Sudah ada** (Stage 3) — tidak diubah |
| `/production/weekly-plan/edit/:id` | Edit plan | **Sudah ada** (Stage 3) — tidak diubah |
| `/production/weekly-plan/:id` | **Plan Detail (baru)** — shell dengan 4 tab | Baru |

Satu halaman detail dengan tab, bukan banyak route terpisah — mengikuti pola
`ModuleTabs`/`Tabs` yang sudah ada. Empat tab mewadahi keenam halaman yang
diminta:

| Tab | Mewadahi permintaan | Isi |
|---|---|---|
| 1. **Ringkasan Kalkulasi** | Calculation Result | Tombol Hitung, ringkasan demand/allocated/backlog/S1/S2/overtime/spare/overload, weekly summary, banner status |
| 2. **Alokasi Harian** | Daily Allocation | Per tanggal → per line: `plannedQtyPcs`, S1, S2, backlog, menit, spare, overload; baris validasi invarian |
| 3. **Alokasi Part & Shift** | Part Allocation | Per tanggal → per part → shift: pcs, menit normal, menit overtime; urutan kanban |
| 4. **Data Tersimpan** | Plan Detail (baca ulang) | Plan + lines + days dari `GET /weekly-plan/:id`; hasil persist; aksi simpan/overwrite alokasi |

### 1.2 Komponen per halaman

**Tab 1 — Ringkasan Kalkulasi**

- Tombol **Hitung** (admin): `POST /weekly-plan/:id/calculate` tanpa `persist`
  (preview, tidak menulis DB). Hasil disimpan di state halaman.
- `StatCard` grid: Total demand (pcs) = Σ `customerCollectQty` line; Teralokasi
  (pcs) = Σ `plannedQtyPcs` antar hari; Backlog (pcs) = Σ `backlogPcs`; S1 (pcs),
  S2 (pcs); Overtime (menit) = Σ `overtimeMinutes`; Spare (menit) = Σ
  `totalSpareMinutes`; Overload (menit) = Σ `overloadMinutes`; hari dengan
  overload.
- Label satuan selalu eksplisit: "pcs" atau "menit" di header kolom dan sub-label
  StatCard.
- Banner `operationalReady === false` (Callout warning): Stage 4 belum siap
  operasional; sebutkan blocker (A-02/A-06/A-08, cycle time, kalender, shift).
- Banner overload (Callout danger) bila `weeklySummary.daysWithOverload > 0`.
- Baris validasi invarian, seperti demo:
  - `✓ plannedQtyPcs = S1 + S2` per baris (dicek dari data; tampil gagal + nilai
    bila tidak terpenuhi — kondisi ini seharusnya mustahil, jadi tampilnya
    berarti bug data dan harus terlihat).
  - `✓ allocated + backlog = demand` per hari.

**Tab 2 — Alokasi Harian**

- `DataTable` per tanggal (baris grup) → kolom: Part Number, Demand harian
  (`Day.customerCollectQty`), `plannedQtyPcs`, S1 (pcs), S2 (pcs), Backlog (pcs),
  Menit total, Menit normal, Menit overtime, Spare (menit), Status hari
  (`OK`/`OVERLOAD`/`MASTER_DATA_MISSING`/`KANBAN_FORCED_OVERTIME`/`NO_ACTIVE_SHIFT`
  sebagai Badge).
- Backlog selalu kolom terpisah, tidak pernah digabung ke planned.
- Demand tidak terduplikasi: header tabel menjelaskan demand harian per tanggal;
  `plannedQtyPcs` hanya pcs teralokasi hari itu (PQ-01 Opsi C).
- Baris validasi di footer tiap tanggal: `planned + backlog = demand harian` dan
  Σ antar hari = demand mingguan.
- Warning per hari (`alloc.warnings`) ditampilkan sebagai ikon + tooltip/expand.

**Tab 3 — Alokasi Part & Shift**

- `DataTable`: Tanggal, Part Number, Shift (S1/S2), Pcs, Menit normal, Menit
  overtime, dari `partShiftAllocations`.
- Opsional (fase 2): rincian urutan kanban dari `s1Units`/`s2Units`
  (`sequence`, `pcs`, `isPartial`) dalam expand row.
- Kanban parsial ditandai (`isPartial`), sesuai A-04.

**Tab 4 — Data Tersimpan (Plan Detail)**

- Baca ulang `GET /weekly-plan/:id`: planNumber, revision, periode, hari kerja,
  status, notes, lines (cycle time, qtyPerKanban, kanbanRequired, remainder),
  days per line (tanggal, demand harian, plannedKanban, partialPcs,
  cumulativeQty; plus `plannedQtyPcs`/`backlogPcs` bila sudah dipersist).
- Aksi (admin):
  - **Simpan hasil kalkulasi** → `POST /weekly-plan/:id/calculate?persist=1`.
  - **Hitung ulang & timpa** → `?persist=1&persistOverwrite=1`; bila API
    balik 409, tampilkan pesan eksplisit dan konfirmasi overwrite.
- Catatan desain: `GET /weekly-plan/:id` saat ini mengembalikan days dari Prisma
  include penuh (`routes/weeklyPlan.ts:90-108`), jadi kolom `plannedQtyPcs`/
  `backlogPcs` yang sudah dipersist ikut terkirim; frontend type
  `WeeklyPlanDay` perlu diperluas (opsional) untuk menampilkannya.

### 1.3 Tema visual

- Aksen oranye Welding Department `#ff6600` — sama dengan demo. Tone `orange`
  sudah ada di `Tone` (`types/index.ts:29`) dan dipakai `Badge`/`Button`.
- Status: `OK` → success; `OVERLOAD` → danger; `MASTER_DATA_MISSING` → warning;
  `KANBAN_FORCED_OVERTIME` → orange; `NO_ACTIVE_SHIFT` → neutral.
- Layout tabel desktop: `minWidth` seperti list (≥1200px), kolom angka rata
  kanan, satuan di header. Tidak perlu varian mobile khusus — pola tabel
  horizontal scroll yang sudah ada.

---

## 2. Alur pengguna

1. **Buat plan** (sudah ada): Admin buka `/production/weekly-plan/create`,
   isi periode + kebutuhan per Part Number, simpan → draft.
2. **Daftar**: Admin buka `/production/weekly-plan`, lihat status, master data,
   periode; klik aksi **Detail** → `/production/weekly-plan/:id`.
3. **Hitung (preview)**: Tab Ringkasan Kalkulasi → tombol **Hitung** →
   `POST /weekly-plan/:id/calculate` (tanpa persist). Ringkasan, alokasi harian,
   alokasi part, dan banner terisi dari response. Tidak ada tulisan ke DB.
4. **Periksa hasil**: Tab Alokasi Harian dan Alokasi Part & Shift. Baris
   validasi invarian tampil; overload dan backlog terlihat jelas; warning dan
   `masterDataIssues` per hari tampil.
5. **Simpan (persist)**: Tab Data Tersimpan → **Simpan hasil kalkulasi**
   (`persist=1`) → `persistResult.daysUpdated` + `hasOverload` ditampilkan.
   Bila sudah ada alokasi tersimpan, API menolak dengan 409; UI menawarkan
   **Hitung ulang & timpa** dengan konfirmasi eksplisit.
6. **Baca ulang**: Kapan pun, tab Data Tersimpan menampilkan plan + hasil
   persist dari `GET /weekly-plan/:id`.
7. **Approval overload & release** (visual saja, nonaktif): tombol tampil
   **disabled** dengan tooltip "Menunggu keputusan bisnis dan endpoint release".
   Tidak ada aksi operasional.

---

## 3. Mapping API dan tipe data

### 3.1 Endpoint (semua sudah ada; tidak ada endpoint baru)

| Aksi | Endpoint | Role backend | Catatan |
|---|---|---|---|
| Daftar plan | `GET /weekly-plan` | login (nav admin) | `listWeeklyPlans` sudah ada |
| Baca plan | `GET /weekly-plan/:id` | login (nav admin) | `getWeeklyPlan` sudah ada |
| Buat plan | `POST /weekly-plan` | `admin` | sudah ada |
| Edit plan | `PATCH /weekly-plan/:id` | `admin` | sudah ada |
| Batalkan | `POST /weekly-plan/:id/cancel` | `admin` | sudah ada |
| Kalkulasi + persist | `POST /weekly-plan/:id/calculate?persist=0|1&persistOverwrite=0|1` | `admin` | **baru dipakai frontend**; 409 bila persist dobal tanpa overwrite |

Sumber: `backend/src/routes/weeklyPlan.ts:55,90,110,219,331,477`.

### 3.2 Bentuk response calculate (sudah final di backend)

Response `POST /:id/calculate` (`routes/weeklyPlan.ts:367-471`):

- `operationalReady: boolean`
- `persistResult: { daysUpdated: number; hasOverload: boolean } | null`
- `plan`: id, planNumber, status, hasOverload, lines (dengan `days[].customerCollectQty` harian)
- `weeklySummary`: `{ totalMinutes, totalBacklogMinutes, totalBacklogPcs, daysWithOverload, daysWithMasterDataMissing, daysWithForcedOvertime }`
- `dailyAllocations[]`: collectDate, productionDate, totalMinutes,
  overloadMinutes, allocationStatus, warnings, masterDataIssues, targetShift,
  normalMinutes, overtimeMinutes, normalSpareMinutes, overtimeSpareMinutes,
  totalSpareMinutes, s1Units/s2Units/backlogUnits (partNumber, sequence, pcs,
  durationMinutes, isPartial), `partShiftAllocations` (partNumber, shift,
  totalPcs, totalMinutes, normalMinutes, overtimeMinutes), `lines` (lineId,
  partNumber, plannedQtyPcs, totalMinutes, cycleTimeSeconds, masterDataStatus,
  s1Pcs, s2Pcs, backlogPcs).

### 3.3 Type frontend yang harus diperbarui (fase implementasi, bukan sekarang)

`frontend/src/types/index.ts` — tipe `DailyAllocation` (baris 524-543) belum
mencerminkan response backend:

- `DailyAllocation.lines[]`: tambah `partNumber: string`, `s1Pcs: number`,
  `s2Pcs: number`, `backlogPcs: number` (saat ini plannedQtyPcs saja tanpa
  s1/s2/backlog).
- `DailyAllocation`: tambah `warnings: string[]`, `masterDataIssues: string[]`,
  `overloadMinutes: number`, `partShiftAllocations`, `s1Units`, `s2Units`,
  `backlogUnits`.
- Tambah `WeeklySummary`, `PartShiftAllocation`, `KanbanUnitView`,
  `WeeklyPlanCalculateResponse` (operationalReady, persistResult, plan,
  weeklySummary, dailyAllocations).
- Perluas `WeeklyPlanDay` dengan `plannedQtyPcs?: number`, `backlogPcs?: number`
  (untuk tab Data Tersimpan).
- Perluas `allocationStatus` union di tipe frontend: backend mengembalikan
  `'OK' | 'MASTER_DATA_MISSING' | 'KANBAN_FORCED_OVERTIME' | 'OVERLOAD' | 'NO_ACTIVE_SHIFT'`
  (`productionPlanningCore.ts:165-170`), tipe frontend hanya dua pertama.

### 3.4 API client

`frontend/src/lib/weeklyPlanApi.ts` — tambah satu fungsi:

```ts
export async function calculateWeeklyPlan(
  id: string,
  opts?: { persist?: boolean; persistOverwrite?: boolean }
): Promise<WeeklyPlanCalculateResponse> {
  const q = new URLSearchParams()
  if (opts?.persist) q.set('persist', '1')
  if (opts?.persistOverwrite) q.set('persistOverwrite', '1')
  const suffix = q.toString() ? `?${q.toString()}` : ''
  return api.post<WeeklyPlanCalculateResponse>(`/weekly-plan/${id}/calculate${suffix}`)
}
```

---

## 4. Role dan hak akses

Diperiksa dari source, bukan asumsi:

- Role sistem (`types/index.ts:1-7`): `operator_assy`, `operator_sub_assy`,
  `operator_both`, `leader`, `admin`, `management`.
- Backend (`routes/weeklyPlan.ts`): create/edit/calculate/cancel =
  `requireRole('admin')`. GET list/detail tanpa pembatasan role tambahan
  (cukup login).
- Frontend navigasi: group `weeklyPlan` dan item `/production/weekly-plan`
  roles `['admin']` (`data/navigation.ts:164-173`).
- **Keputusan desain**: seluruh route Stage 4 memakai roles `['admin']` di
  navigasi; tombol aksi (Hitung, Simpan, Timpa) juga dicek `isAdmin` seperti
  pola `WeeklyPlanListPage`. **Tidak ada permission baru dibuat.** Leader dan
  management tidak mendapat aksi operasional karena backend menolaknya.
- A-05 (approve overload) dan release: dirancang visual (tombol disabled),
  karena endpoint approval/release belum ada dan kesiapan bisnis belum lengkap.
- A-07: perubahan cycle time hanya via `/master/cycle-time` (sudah admin-only);
  UI Stage 4 hanya menampilkan `cycleTimeSeconds` dan link ke master data bila
  `MASTER_DATA_MISSING`.

---

## 5. Komponen yang bisa digunakan ulang

Sudah ada di `frontend/src/components/ui/`:

| Komponen | Pemakaian |
|---|---|
| `PageHeader` | Header tiap halaman/tab |
| `StatCard` | Ringkasan demand/allocated/backlog/S1/S2/overtime/spare/overload |
| `DataTable` | Tabel alokasi harian, part-shift, data tersimpan |
| `Badge` / `StatusBadge` | Status hari, status plan, master data |
| `Callout` | Banner operationalReady, overload, error/sukses |
| `Tabs` | Empat tab halaman detail |
| `Button` | Hitung, simpan, timpa (variant primary/secondary/danger) |
| `SectionCard`, `Field`, `FormDialog`, `EmptyState`, `SearchInput` | Form kecil, konfirmasi, kosong |
| `ConfirmationContext` | Konfirmasi persist overwrite (pola `useConfirm` yang sudah ada) |

Komponen baru (kecil, satu file masing-masing, di
`pages/production/weekly-plan/` atau `components/production/`):

- `InvariantCheckRow` — baris `✓/✗` validasi invarian (pola demo).
- `OverloadBanner` — Callout danger + ringkasan hari overload.
- `AllocationStatusBadge` — mapping `allocationStatus` → tone/label.

---

## 6. Bagian yang masih menunggu keputusan bisnis

Status dari [STAGE4-USER-DECISIONS.md](./STAGE4-USER-DECISIONS.md)
(PQ-01 dan PQ-02 sudah `SUDAH DIJAWAB` 2026-12-12):

| Item | Status | Dampak ke UI |
|---|---|---|
| A-08 cycle time & efisiensi 85% | `BELUM DIJAWAB` | Nilai menit bisa berubah rumus; UI tidak hard-code faktor 85%, hanya menampilkan hasil API |
| A-02 buffer 4 jam | `BELUM DIJAWAB` | Demand vs available belum tampil; kolom "demand" saat ini = customer collect |
| A-06 tanggal produksi vs collect | `BELUM DIJAWAB` | UI menampilkan `collectDate` dan `productionDate` terpisah (dua kolom) supaya aman untuk kedua keputusan |
| MD-01..MD-05 cycle time 5 part | `PERLU DATA` | Baris `MASTER_DATA_MISSING` + link ke `/master/cycle-time` |
| CFG-01 ShiftConfig S1 overtime | `PERLU DATA` | Menit overtime ditampilkan apa adanya dari API |
| CFG-02 ProductionCalendar | `PERLU DATA` | Periode mengikuti input Admin + fallback kalender; tidak ada klaim "kalender resmi" di UI |

Konsekuensi desain:

- Selama blocker terbuka, banner `operationalReady=false` selalu tampil dan
  tombol approval/release tetap disabled. Ini mekanis dari response API
  (`operationalReady`), bukan flag frontend manual.
- UI tidak mengaktifkan kalkulasi operasional baru: tombol Hitung memanggil
  endpoint yang sudah ada dan by default tidak persist — sama dengan perilaku
  audit read-only.
- Demo tetap terpisah di port sendiri dengan guard `WPC_STAGE4_DEMO=1`; tidak
  ada kode demo yang diimpor ke route produksi.

---

## 7. Urutan implementasi bertahap

Setiap fase kecil, teruji, dan tidak menyentuh backend:

1. **Tipe + API client** — **SELESAI 2026-12-14**: perbarui `types/index.ts`,
   tambah `calculateWeeklyPlan` di `weeklyPlanApi.ts`.
2. **Shell Plan Detail + tab Ringkasan** — **SELESAI 2026-12-14**: route
   `/production/weekly-plan/:id`, aksi Detail, tombol Hitung, StatCard, banner.
3. **Tab Alokasi Harian** — **SELESAI 2026-12-14**: grup per tanggal, tabel
   per line, `InvariantCheckRow`, badge status, warning/master data, state
   loading/empty/error, responsif.
4. **Tab Alokasi Part & Shift** — **SELESAI 2026-12-14**: tabel
   partShiftAllocations, s1Units/s2Units/backlogUnits, grouping tanggal → part →
   shift, pcs/kanban/menit per shift, backlog terpisah, ringkasan S1/S2/backlog,
   penjelasan kanban parsial, state loading/empty/error, responsif.
5. **Tab Data Tersimpan** — **SELESAI 2026-12-14**: baca ulang plan, stat cards, tabel dengan kolom lengkap (part, tanggal produksi/collect, planned, S1/S2 menit, backlog, status, waktu simpan). Button Simpan/Timpa dinonaktifkan dengan tooltip gate `STAGE4_PERSIST_ACTIVATED = false`. Handler `handlePersist(overwrite)` siap: memakai `useConfirmation`, menangani 409 via `describePersistError`. Persistence UI disiapkan namun operasional ditahan.
6. **Aksi visual nonaktif** - **SELESAI 2026-12-14**: tab Persetujuan Overload &
   Rilis Produksi, tombol selalu disabled dengan tooltip alasan.
7. **Uji & verifikasi** - **SELESAI 2026-12-15**: browser QA mock Fase 1-2 46/46,
   Fase 3 35/35, Fase 4 31/31, Fase 5 27/27, Fase 6-7 42/42 (total 181/181),
   0 console error; frontend test 252/252, backend 280/280, typecheck, build lulus.
   Cakupan baru: role non-Admin, rencana cancelled, state sebelum kalkulasi, dan
   tidak ada request persist/overwrite/approval/release dari UI.
   Bukti: [docs/qa/stage4-phase1-2/README.md](../../bukti-qa/stage4-phase1-2/README.md),
   [STAGE4-FINAL-REGRESSION-REPORT.md](./STAGE4-FINAL-REGRESSION-REPORT.md).

Hasil implementasi fase 1 & 2:

- File diubah: `frontend/src/types/index.ts`, `frontend/src/lib/weeklyPlanApi.ts`,
  `frontend/src/App.tsx`, `frontend/src/pages/production/WeeklyPlanListPage.tsx`.
- File baru: `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`,
  `frontend/tests/weeklyPlanStage4Phase1.test.ts`.
- Commit lokal `ae5ef95`, tanpa push.
- Backend tidak diubah sama sekali. Satu-satunya kebutuhan backend yang
  diketahui (response `GET /:id` sudah memuat days lengkap) sudah terpenuhi.

Hasil implementasi fase 3:

- File baru: `frontend/src/lib/dailyAllocationView.ts`,
  `frontend/tests/weeklyPlanStage4Phase3.test.ts`.
- File diubah: `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`.
- Helper hanya menggabungkan tampilan: demand harian diambil dari plan day
  (`productionDate`/`collectDate` tidak diubah frontend), angka alokasi tetap
  dari response backend. Tidak ada perhitungan ulang alokasi di frontend.
- Backend, algoritma, schema, migration, dan database tidak disentuh.
  Tanpa commit/push.

Hasil implementasi fase 4:

- File baru: `frontend/src/lib/partShiftView.ts`,
  `frontend/tests/weeklyPlanStage4Phase4.test.ts`.
- File diubah: `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`,
  `docs/qa/stage4-phase1-2/mockApi.mjs`.
- Helper hanya menggabungkan tampilan: pcs/kanban/menit per shift dan backlog
  diambil dari `partShiftAllocations`, `s1Units`, `s2Units`, `backlogUnits` di
  response backend. Tidak ada perhitungan ulang alokasi di frontend. Backlog
  ditampilkan terpisah dari alokasi produksi.
- Backend, algoritma, schema, migration, dan database tidak disentuh.
  Tanpa commit/push.

## 8. Skenario pengujian UI

Status kolom: **L** = lulus otomatis (unit test), **B** = lulus browser QA
dengan API mock (diperbarui 2026-12-15), **M** = belum diverifikasi.

| # | Skenario | Ekspektasi | Status |
|---|---|---|---|
| 1 | Buka detail plan draft | Tab tampil, banner "belum dihitung", tombol Hitung aktif (admin), tidak tersedia untuk non-admin | L + B (admin & non-Admin) |
| 2 | Hitung plan dengan 5 part dummy & cycle time NULL | `MASTER_DATA_MISSING` di baris part terkait, banner operationalReady=false, link ke master cycle-time | B |
| 3 | Hitung plan normal (demand kecil, semua teralokasi) | Backlog = 0 di semua hari; baris validasi `plannedQtyPcs = S1 + S2` hijau; `allocated + backlog = demand` hijau | L + B (invarian); hari normal belum diuji browser |
| 4 | Hitung plan overload (demand besar) | Status hari `OVERLOAD`, kolom backlog > 0, `planned + backlog = demand` tetap hijau, banner overload tampil | L + B |
| 5 | Invarian agregat | Σ `plannedQtyPcs` antar hari = Σ demand; Σ (planned+backlog) = demand mingguan (PQ-01 C); baris line tanpa unit tampil dengan 0 (PQ-02 A) | L + B (invarian); PQ-02 L |
| 6 | Demand tidak terduplikasi | Kolom demand harian per tanggal ≠ demand mingguan; header menjelaskan sumber kolom | L + B (total mingguan hanya sekali) |
| 7 | Satuan jelas | Semua kolom pcs/menit berlabel "pcs"/"menit"; angka rata kanan | L + B |
| 8 | Persist pertama | `persist=1` → `persistResult.daysUpdated` tampil; tab Data Tersimpan menampilkan `plannedQtyPcs`/`backlogPcs` yang tersimpan | L + B (27/27 mock) |
| 9 | Persist dobal tanpa overwrite | API 409 → pesan eksplisit + konfirmasi; setelah `persistOverwrite=1` berhasil dengan konfirmasi | L + B (mock 409/overwrite) |
| 10 | Tombol approval overload & release | Selalu disabled, tooltip menjelaskan menunggu keputusan bisnis/endpoint; tidak ada request approval/release | L + B (42/42) |
| 11 | Akses role | Leader/management/operator tidak melihat item navigasi; akses langsung URL diblokir RoleGuard | L + B (leader) |
| 12 | Cancel plan lalu buka detail | Status `cancelled` tampil; tombol Hitung/Simpan disabled | L + B (fixture `plan-cancelled`) |
| 13 | Kalkulasi tidak menulis DB | Preview (tanpa persist) → `GET /weekly-plan/:id` masih tanpa `plannedQtyPcs` | L (client tanpa flag) + B (mock tanpa persist) |
| 14 | Tab Alokasi Part & Shift | Grup tanggal → part → shift, pcs/kanban/menit per shift, backlog terpisah, ringkasan S1/S2/backlog, penjelasan kanban parsial | B |

---

## 9. Status

- **Fase 1–7 SELESAI** (Fase 1–5 2026-12-14, Fase 6–7 2026-12-15).
- **UI approval/release terintegrasi API backend (2026-12-16)**: detail di
  [STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md](./STAGE4-FRONTEND-APPROVAL-RELEASE-INTEGRATION.md).
- Browser QA headless Edge + API mock: Fase 1–2 46/46, Fase 3 35/35, Fase 4
  31/31, Fase 5 27/27, Fase 6–7 42/42. Total 181/181 check lulus, 0 console error.
- Frontend test 268/268 lulus (termasuk 12 skenario regresi approval/release);
  typecheck + build frontend lulus.
- Bug QA/audit ditemukan dan diperbaiki: `formatDateIndo()` gagal pada ISO datetime
  Prisma (`RangeError: Invalid time value`) sehingga list/detail crash; kini
  suffix hanya untuk `YYYY-MM-DD`. Fase 7: nilai statistik tab Rilis yang
  dikarang, crash tab Persetujuan sebelum kalkulasi, sub-route detail tanpa
  guard role, dan typo label.
- Commit lokal `e0d78c9` untuk Fase 3–5; perubahan Fase 6–7 belum di-commit,
  tanpa push. Backend/schema/migration/database/`.env` tidak disentuh.
- Persistence UI disiapkan namun operasional ditahan
  (`STAGE4_PERSIST_ACTIVATED = false`); tidak ada request persist/overwrite/
  approval/release dari UI. Handler approval/release siap terhubung API backend
  asli dan aktif hanya saat gate dibuka.
- Menunggu keputusan A-08, A-02, A-06, MD-01..05, CFG-01, CFG-02 tetap menjadi
  prasyarat GO operasional; implementasi UI boleh lanjut karena bersifat
  tampilan dan tidak mengaktifkan aksi operasional.
