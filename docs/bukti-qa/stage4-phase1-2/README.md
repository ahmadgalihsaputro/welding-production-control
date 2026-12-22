# QA Stage 4 Fase 1–5 — Weekly Production Plan UI

Tanggal: 2026-12-14
Cakupan: halaman daftar `/production/weekly-plan`, halaman detail
`/production/weekly-plan/:id` (4 tab, kalkulasi preview), tab Alokasi Harian,
tab Alokasi Part & Shift, dan tab Data Tersimpan (Fase 5).

## Hasil

- Browser automation (headless Edge via Chrome DevTools Protocol): Fase 1-2
  **46/46 check lulus**, Fase 3 **35/35 check lulus**, Fase 4 **31/31 check
  lulus**, Fase 5 **27/27 check lulus**, Fase 6-7 **42/42 check lulus**
  (total 181/181), 0 console error.
- Frontend test: **252/252 lulus** (termasuk 9 test Fase 1, 10 test
  `tests/weeklyPlanStage4Phase3.test.ts`, 10 test
  `tests/weeklyPlanStage4Phase4.test.ts`, 9 test `tests/weeklyPlanStage4Phase5.test.ts`,
  12 test `tests/weeklyPlanStage4Phase6.test.ts`, 2 test `tests/weeklyPlanDate.test.ts`,
  3 test tambahan persist options).
- Backend test: **280/280 lulus**, typecheck backend lulus. Backend tidak diubah.
- Database `wpc` tidak disentuh. QA hanya memakai API mock di port 4400.
  Tidak ada persist/approval/release yang diaktifkan. Tanpa commit/push.

Screenshot ada di `docs/qa/stage4-phase1-2/screenshots/` (artefak lokal, tidak di-commit).

## Cara menjalankan ulang

Tiga terminal, dari root repo:

```powershell
# 1. Mock API (fixture JSON, tanpa DB) — port 4400
node docs/qa/stage4-phase1-2/mockApi.mjs

# 2. Vite dev server dengan API mock — port 5174
cd frontend
$env:VITE_API_URL='http://127.0.0.1:4400/api'
node node_modules/vite/bin/vite.js --port 5174 --strictPort

# 3. Headless Edge + driver CDP
cd ..
& 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' --headless=new `
  --remote-debugging-port=9333 --remote-allow-origins=* `
  --user-data-dir="$PWD\docs\qa\stage4-phase1-2\edge-profile" --window-size=1440,900 about:blank
node docs/qa/stage4-phase1-2/qaDriver.mjs
# Tab Alokasi Harian (Fase 3)
node docs/qa/stage4-phase1-2/qaDriverPhase3.mjs
# Tab Alokasi Part & Shift (Fase 4)
node docs/qa/stage4-phase1-2/qaDriverPhase4.mjs
# Tab Data Tersimpan (Fase 5)
node docs/qa/stage4-phase1-2/qaDriverPhase5.mjs
```

Driver menulis `screenshots/qa-result.json` (Fase 1–2),
`screenshots/qa-result-phase3.json` (Fase 3), dan
`screenshots/qa-result-phase4.json` (Fase 4): semua check + console error +
request gagal.
`.env` tidak diubah; API diarahkan lewat env var proses saja.

Login mock: user `qa.admin` / password apa pun (mock tidak memvalidasi), role `admin`,
`workAreas: []`. `POST /auth/login` mengembalikan `{ token, user }`; `GET /auth/me`
mengembalikan user yang sama; token disimpan di `wpc.api-token.v1`.

## Fixture

`mockApi.mjs` memakai satu rencana draft `QA-WP-0001` (id `plan-qa-1`), satu
rencana `plan-error` untuk simulasi kegagalan kalkulasi (HTTP 500
`QA simulated calculation failure.`), satu rencana `plan-empty`
(`QA-WP-EMPTY`) yang kalkulasinya mengembalikan `dailyAllocations: []`, satu
rencana `plan-saved` (`QA-WP-SAVED`) dengan hari-hari yang sudah dialokasikan
dan ditulis (staging field Stage 4) untuk uji tab Data Tersimpan dan
penanganan 409, dan satu rencana `plan-cancelled` (`QA-WP-CANCELLED`,
status `cancelled`) untuk uji tampilan status pembatalan.

Login mock: `qa.admin` (role `admin`) dan `qa.leader` (role `leader`, untuk uji
RoleGuard). Password apa pun diterima karena mock tidak memverifikasi.

Angka fixture konsisten:

| Item | Nilai |
|---|---|
| Demand mingguan | 2.500 pcs (2.200 + 300) |
| Teralokasi | 1.950 pcs |
| Backlog | 550 pcs |
| Shift 1 / Shift 2 | 1.380 / 570 pcs |
| Overtime / Spare / Overload | 570 / 2.320 / 550 menit |
| `operationalReady` | `false` (line 5220BA42 cycle time kosong) |
| Overload | 1 hari (2026-12-16), 550 menit |
| Invarian | `plannedQtyPcs = S1 + S2` dan `allocated + backlog = demand` per hari |

Tanggal dikirim sebagai ISO datetime (`2026-12-14T00:00:00.000Z`), sama seperti
respons Prisma/Express yang sebenarnya.

## Skenario

| # | Skenario | Status | Bukti |
|---|---|---|---|
| 1 | List page + tombol Detail | Lulus | `02-list-desktop.png`, check `Detail action present` |
| 2 | Navigasi 4 tab | Lulus | `06`–`08`, check `tab opens: *`, `* content` |
| 3 | Loading state | Lulus | `04-calculate-loading.png`, spinner terlihat saat POST calculate (delay 1,2 dtk) |
| 4 | Error state | Lulus | `09-error-state.png`, pesan backend tampil |
| 5 | Hasil kalkulasi `operationalReady=false` | Lulus | `05-summary-desktop.png`, banner "belum dapat dipakai sebagai rencana produksi resmi" |
| 6 | Ringkasan angka | Lulus | 8 StatCard + nilai 2.500 / 1.950 / 550 / 1.380 / 570 / 570 / 2.320 / 550 |
| 7 | `plannedQtyPcs = S1 + S2` | Lulus | label invarian tampil, 0 tanda `✗` |
| 8 | `allocated + backlog = demand` | Lulus | label invarian tampil, 0 tanda `✗` |
| 9 | Layout desktop/mobile | Lulus | `02`, `10`, `11`, `12`; tanpa overflow horizontal 1440 px dan 390 px; stat grid 1 kolom di mobile |
| 10 | Kembali ke list + pindah tab | Lulus | check `back navigation returns to list`, `return to summary tab keeps result` |

## Skenario Fase 3 (Alokasi Harian)

Driver `qaDriverPhase3.mjs`, 35/35 lulus, 0 console error. Screenshot `13`–`17`.

| # | Skenario | Status | Bukti |
|---|---|---|---|
| 1 | Beberapa tanggal dan beberapa line | Lulus | 5 grup tanggal, 2 baris line per tanggal (`14-daily-desktop.png`) |
| 2 | `plannedQtyPcs = S1 + S2` | Lulus | label invarian per hari, 0 tanda `✗` |
| 3 | Demand harian = allocated + backlog | Lulus | hari overload 1.860 = 1.310 planned + 550 backlog |
| 4 | Line tanpa alokasi tetap tampil 0 | Lulus | baris `5220BA42` tampil di semua tanggal (test unit: baris 0) |
| 5 | Backlog dan spare tidak tertukar | Lulus | kolom `Backlog (pcs)` vs `Total spare (menit)` terpisah |
| 6 | Production date dan collect date terpisah | Lulus | dua label berdampingan; backend saat ini `productionDate = collectDate` (A-06) |
| 7 | Loading, error, empty state | Lulus | `13-daily-loading.png`, `15-daily-error.png`, `16-daily-empty.png` |
| 8 | Desktop dan mobile | Lulus | `14`, `17`; tanpa overflow halaman di 1440 px dan 390 px; tabel scroll di `.table-wrap`; stat card 1 kolom |
| 9 | Total mingguan tidak berulang per tanggal | Lulus | teks `2.500` hanya sekali (stat card) |
| 10 | Status, warning, master data dari backend | Lulus | badge `Overload`/`Master Data Kurang`, warning dan issue backend tampil |

## Skenario Fase 4 (Alokasi Part & Shift)

Driver `qaDriverPhase4.mjs`, 31/31 lulus, 0 console error. Screenshot `18`–`22`.

| # | Skenario | Status | Bukti |
|---|---|---|---|
| 1 | Part dengan alokasi Shift 1 saja | Lulus | baris shift 1 tanpa shift 2 (`19-part-desktop.png`) |
| 2 | Part dengan alokasi Shift 2 saja | Lulus | `5220BA42` shift 2 pada tanggal overload |
| 3 | Part dengan alokasi kedua shift | Lulus | `5220AU50` shift 1 dan 2 pada satu tanggal |
| 4 | Kanban parsial | Lulus | unit parsial dihitung 1, badge `parsial` di kolom kanban |
| 5 | Backlog terpisah dari alokasi | Lulus | tabel "Backlog (tidak dialokasikan)" terpisah dari tabel shift |
| 6 | Beberapa Part Number dalam satu hari | Lulus | 2 part per tanggal, diurutkan part lalu shift |
| 7 | Beberapa tanggal produksi | Lulus | 5 grup tanggal dengan tanggal produksi dan collect terpisah |
| 8 | Data kosong dan field opsional | Lulus | fixture `plan-empty`, line tanpa unit = null |
| 9 | Loading, error, empty state | Lulus | `18-part-loading.png`, `20-part-error.png`, `21-part-empty.png` |
| 10 | Desktop dan mobile | Lulus | `19`, `22`; tanpa overflow halaman 1440 px dan 390 px; tabel scroll di wrapper |

## Skenario Fase 5 (Data Tersimpan)

Driver `qaDriverPhase5.mjs`, 27/27 lulus, 0 console error. Screenshot `23`–`27`.

| # | Skenario | Status | Bukti |
|---|---|---|---|
| 1 | Tab Data Tersimpan muncul di 4 tab | Lulus | check `tab opens: Data Tersimpan` |
| 2 | State loading: "Memuat data rencana…" | Lulus | spinner muncul saat GET plan await |
| 3 | State empty: "Belum ada data tersimpan" | Lulus | muncul saat plan tanpa allocationStatus |
| 4 | Tampilkan stat cards: hari tersimpan, planned, backlog, overload | Lulus | 4 StatCard dengan nilai fixture |
| 5 | Tabel kolom lengkap: part, tanggal produksi/collect, planned, S1/S2 menit, backlog, status, waktu simpan | Lulus | cek semua header kolom |
| 6 | Button Simpan Timpa dinonaktifkan dengan tooltip gate | Lulus | `disabled`, `title` berisi "Stage 4 belum diaktifkan" |
| 7 | Preview vs Saved dipisah eksplisit | Lulus | callout "Hasil kalkulasi adalah preview" |
| 8 | 409 conflict pada calculate?persist=1 | Lulus | mock mengembalikan 409, UI tampilkan pesan "Gunakan Timpa" |
| 9 | Calculate dengan persistOverwrite=1 | Lulus | mock mengembalikan 200 dengan `persistResult` |
| 10 | Desktop dan mobile | Lulus | `23`, `27`; tanpa overflow 1440 px dan 390 px; tabel scroll di wrapper |
| 11 | Waktu simpan ditampilkan format lokal | Lulus | kolom "Waktu simpan" format `YYYY-MM-DD HH:mm:ss` |
| 12 | Status badge dengan tone sesuai allocationStatus | Lulus | OK = green, OVERLOAD = orange, dll |

## Skenario Fase 6-7 (Persetujuan, Rilis, Regresi Akhir)

Driver `qaDriverPhase6.mjs`, 42/42 lulus, 0 console error. Screenshot `25`–`28`
(plus tangkapan Fase 1-5 yang dijalankan ulang). Cakupan:

| # | Skenario | Status | Bukti |
|---|---|---|---|
| 1 | Tab Persetujuan/Rilis dibuka sebelum kalkulasi | Lulus | state "Belum dihitung", tidak crash, aksi tidak tersedia/disabled |
| 2 | Statistik Persetujuan dari API | Lulus | Hari Overload 1, Backlog 550 pcs, Overload 550 menit |
| 3 | Statistik Rilis dari API | Lulus | Total Demand 2.500, Terallokasi 1.950, Backlog 550, Overload 550 |
| 4 | Tombol Setujui Overload disabled + tooltip | Lulus | `disabled`, tooltip memuat "Endpoint approval/release belum tersedia" |
| 5 | Tombol Rilis Produksi disabled + tooltip | Lulus | `disabled`, tooltip memuat "Migrasi Stage 4 belum diterapkan" |
| 6 | Rencana `cancelled` | Lulus | badge "Dibatalkan", tanpa tombol Hitung, tab aksi kosong |
| 7 | Role non-Admin (`qa.leader`) | Lulus | "Akses dibatasi", tanpa tombol Hitung/Setujui/Rilis |
| 8 | Gate aktivasi | Lulus | tidak ada request `persist=1`/`persistOverwrite=1` atau approval/release; semua calculate preview-only |
| 9 | Desktop dan mobile | Lulus | tanpa overflow 1440 px dan 390 px |
| 10 | Regresi Fase 1-5 | Lulus | 46/46, 35/35, 31/31, 27/27 dijalankan ulang pada 2026-12-15 |

## Temuan dan perbaikan

1. **Crash halaman (ditemukan QA, sudah diperbaiki).** `formatDateIndo()` menambahkan
   `T00:00:00.000Z` ke string tanggal. Respons API weekly plan mengirim ISO datetime
   (`createdAt`, `periodStart`, `periodEnd`), sehingga `new Date()` menjadi invalid dan
   `Intl.DateTimeFormat` melempar `RangeError: Invalid time value`. Akibatnya halaman
   daftar dan detail gagal render saat ada rencana. Perbaikan: hanya tambahkan suffix
   untuk string `YYYY-MM-DD`; test regresi `frontend/tests/weeklyPlanDate.test.ts`.
   Dampaknya nyata pada backend asli karena route mengembalikan objek Prisma apa adanya.
2. **Tanggal ISO mentah di UI (sudah diperbaiki).** Kolom sub-teks list dan baris hari
   di tab Data Tersimpan menampilkan `2026-12-14T00:00:00.000Z`. Sekarang `.slice(0, 10)`.
3. **Tab Alokasi Part & Shift sudah diimplementasi di Fase 4** — bukan
   placeholder. Tab Data Tersimpan masih placeholder (Fase 5).
4. **`daysWithOverload` dan `daysWithForcedOvertime`** hanya dari `weeklySummary` backend;
   UI tidak menghitung ulang. Fixture memakai 1 dan 0.
5. **Fase 3 tidak menemukan bug baru.** Kolom header dibaca case-insensitive oleh
   driver karena CSS `text-transform: uppercase`.
6. **Demand harian** diambil dari `plan.lines[].days[].customerCollectQty` (join
   tampilan), bukan dihitung ulang dari alokasi. Angka alokasi tetap dari response
   backend; `productionDate`/`collectDate` diteruskan apa adanya.
7. **Fase 7: nilai statistik tab Rilis (bug, sudah diperbaiki).** Sebelumnya
   "Total Demand" = `totalBacklogMinutes + totalBacklogPcs` dan "Terbalokasi" =
   `totalBacklogPcs`, sehingga menampilkan angka campur satuan (1.100) dan bukan
   alokasi nyata (1.950). Sekarang memakai `getReleaseInfo()` yang menjumlah baris
   alokasi dan join demand lewat `planDayDemand`.
8. **Fase 7: crash tab Persetujuan sebelum kalkulasi (bug, sudah diperbaiki).**
   Helper menerima objek kosong `{}` saat `result` null dan mengakses
   `weeklySummary.daysWithOverload`. Sekarang null-safe dan tab menampilkan
   "Belum dihitung".
9. **Fase 7: sub-route Admin tanpa guard role (bug, sudah diperbaiki).**
   `rolesForPath('/production/weekly-plan/:id')` jatuh ke `ALL_ROLES`, sehingga
   role non-Admin bisa membuka URL detail. `access.ts` sekarang mewarisi role
   menu induk untuk sub-route; diuji di browser dengan `qa.leader`.
10. **Fase 7: typo UI** "Terbalokasi" dan "belum siapa operasional" diperbaiki
    menjadi "Terallokasi" dan "belum siap operasional".

## Batasan

- Verifikasi memakai API mock, bukan backend asli atau database. Kontrak diambil dari
  `backend/src/routes/weeklyPlan.ts` dan `backend/src/lib/productionPlanningCore.ts`.
- Role non-Admin (`leader`) dan rencana `cancelled` sudah diuji di browser pada
  Fase 7; role `operator` tidak diberi akses menu sehingga hanya diuji lewat
  RoleGuard yang sama.
- Tab Data Tersimpan sudah diimplementasi (Fase 5). Button Simpan/Timpa dinonaktifkan
  dengan gate `STAGE4_PERSIST_ACTIVATED = false`; tidak ada request persist,
  overwrite, approval, atau release dari UI (diverifikasi lewat `Network.requestWillBeSent`).
- `ERR_ABORTED` di file `qa-result*.json` berasal dari navigasi yang membatalkan
  request yang sedang berjalan, bukan kegagalan API (0 console error).
- `docs/qa/stage4-phase1-2/edge-profile/` adalah profil browser QA dan tidak boleh
  di-commit (lihat `.gitignore`).
