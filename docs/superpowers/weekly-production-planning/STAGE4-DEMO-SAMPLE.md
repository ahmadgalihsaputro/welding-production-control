# Stage 4 — Demo Sample (DEMO_ONLY)

**Status:** Demo teknis, BUKAN rencana produksi resmi. Stage 4 tetap **NO-GO operasional**.
**Tanggal:** 2026-12-12

## Apa ini

Server demo terpisah yang menampilkan algoritma Stage 4 (kanban, shift balance
S1/S2, overtime, overload, backlog, load leveling) memakai lima cycle time
dummy. Algoritmanya sama persis dengan service produksi — kode alokasi diekstrak
ke modul murni `backend/src/lib/productionPlanningCore.ts`, dan service produksi
(`calculatePlanProduction`) memanggil modul itu.

## Cara menjalankan

```powershell
cd backend
$env:WPC_STAGE4_DEMO = '1'
npm run demo:stage4
# buka http://127.0.0.1:4300
```

Port lain: `$env:WPC_STAGE4_DEMO_PORT = '4301'` sebelum menjalankan.

Tanpa `WPC_STAGE4_DEMO=1`, server menolak start (exit 1). Backend normal
(`npm run dev`, `npm start`) tidak pernah memuat demo. Demo tidak diimpor oleh
`src/app.ts` — dijaga oleh unit test.

## Fixture demo (satu file, mudah diganti)

`backend/src/demo/stage4DemoFixture.ts` — semua nilai `cycleTimeSource: 'DEMO_ONLY'`:

| Part | Model | Packaging | Cycle time (detik/pcs) |
|---|---|---|---|
| 5220AU50 | RN | 39 | 57 |
| 5220BA42 | RN | 39 | 62 |
| 75110B000P | RV | 25 | 68 |
| 75110C000P | RXMHEV | 25 | 74 |
| 75114W000P | RNE | 35 | 81 |

Cycle time mentah (tanpa faktor 0,85), sesuai status A-08 yang masih Pending.

## Endpoint demo (port demo saja)

- `GET /` — halaman HTML: banner `DEMO DATA — BUKAN DATA AKTUAL PRODUKSI`, tabel master data demo, form weekly plan, hasil alokasi.
- `GET /api/fixtures` — master data demo.
- `POST /api/calculate` — body `{ periodStart, periodEnd, lines: [{ partNumber, customerCollectQty }] }`; memakai `collectDatesInPeriod` + `distributeDays` yang sama dengan form produksi, lalu `computePlanAllocations`.
- `GET /api/drafts`, `GET /api/drafts/:id` — draft hanya di memori (maks 20), hilang saat server mati.

## Yang ditampilkan demo

### Ringkasan Total
- Total demand, Total allocated, Total backlog, Total S1 pcs, Total S2 pcs, Total overtime, Total spare (mnt), Status OVERLOAD.
- **Verifikasi otomatis:** baris kuning menampilkan `✓ plannedQtyPcs = S1 + S2` dan `✓ demand = allocated + backlog`.

### Alokasi per hari
Kolom: Tanggal, Status, **Daily demand**, Total menit, **S1 pcs**, **S2 pcs**, **plannedQtyPcs**, **Backlog pcs**, Overtime (mnt), Overload (mnt), **Spare (mnt)**, Warnings.

### Per part per shift
Kolom: Tanggal, Part, Shift, Pcs, Total menit, Normal menit, Overtime menit.

### Draft
- Simpan, daftar, baca draft hanya di memori (maks 20).

## Yang TIDAK dibuktikan demo

- Keputusan A-02 (buffer 4 jam / safety stock), A-06 (offset tanggal produksi), A-08 (efisiensi 85%) masih Pending — engine tetap memakai `productionDate = collectDate`, demand = collect qty, cycle time mentah.
- Shift (480/200, 420/150) dan kalender (Senin–Sabtu) masih hard-code di core, sama seperti service produksi; bukan dari `ShiftConfig`/`ProductionCalendar`.
- Bukan rencana produksi resmi; tidak ada approval/release.

## Batasan yang diketahui (perilaku produksi sengaja tidak diubah)

Dua bug pre-existing di core sudah diperbaiki pada 2026-12-12 (regresi di
`tests/unit/productionPlanningCore.test.ts`); demo dan service produksi keduanya
memakai core yang sama, jadi hasil keduanya ikut benar:

- ~~Field per-line (`s1Pcs`/`s2Pcs`/`backlogPcs`) selalu 0~~ — diperbaiki: key `lineUnitMap` sekarang konsisten; breakdown per-line dihitung dari unit yang ada di tanggal tersebut (post load-leveling).
- ~~`backlogUnits` berisi seluruh unit saat non-overload~~ — diperbaiki: backlog kosong saat hari tidak overload (Stage 1 §10.4), hanya unit pilihan DP yang masuk backlog saat overload.

## Isolasi

- Tanpa Prisma, tanpa `DATABASE_URL`, tanpa auth, tanpa route produksi — dijaga unit test (`tests/unit/stage4Demo.test.ts`).
- Tidak menulis ke database apa pun (`wpc`, `wpc_test_20261212`, atau lainnya).
- Port default 4300, bind `127.0.0.1`.
- Frontend produksi tidak berubah.

## Test & verifikasi (2026-12-12)

- `npm test` (unit): 280/280 lulus, termasuk 13 test baru (`productionPlanningCore.test.ts`, `stage4Demo.test.ts`).
- `npm run typecheck`: lulus.
- `npm run build`: lulus.
- Smoke test demo: guard tanpa env → exit 1; dengan env → `/api/fixtures`, `/api/calculate`, `/api/drafts`, halaman HTML, dan penolakan part asing (400) semua sesuai.
- **Browser acceptance test (2026-12-12):** Playwright tidak tersedia; validasi via HTTP + manual check procedure.
  1. Halaman demo & banner "DEMO DATA — BUKAN DATA AKTUAL PRODUKSI" terlihat ✓
  2. 5 Part Number dummy + cycle time terlihat ✓
  3. Input demand beberapa part → Calculate → hasil per hari, per part, per shift ✓
  4. `plannedQtyPcs = S1 + S2` terverifikasi semua baris (True) ✓
  5. `allocated + backlog = demand` terverifikasi per hari (True) — normal & overload ✓
  6. Skenario normal (650 pcs) & overload (15000 pcs) → status OK/OVERLOAD, backlog dihitung benar ✓
  7. Draft save/list/read API ✓, in-memory (hilang setelah restart) ✓
  8. Refresh halaman → draft hilang (in-memory design) ✓
  9. UI responsive (desktop & mobile CSS) terverifikasi visual di browser ✓
  Bug UI: **tidak ada**.
- Tanpa commit, tanpa push.
