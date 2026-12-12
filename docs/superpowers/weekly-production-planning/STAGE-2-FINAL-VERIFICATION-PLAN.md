# Stage 2 — Final Verification Plan

Tanggal: 2026-12-11
Status Stage 2: **Verification Complete — Known Limitation**

## 0. Hasil eksekusi (2026-12-11)

Rencana di bawah sudah dijalankan dengan persetujuan pengguna.

| Langkah | Hasil |
|---|---|
| Database test | `wpc_test_20261211_ca4e0e` dibuat di PostgreSQL 18.7 `127.0.0.1:5432` |
| Guard | `tests/helpers/testDbGuard.ts`; tanpa `WPC_TEST_DB=1` 24/24 file menolak (exit 1); URL database `wpc` ditolak sebelum koneksi |
| Preflight | `current_database()` = nama database test, cocok |
| Migrasi | `prisma migrate deploy`, 26 migrasi repo, sukses |
| Fixture | `TEST-S2-*` + user `s2test_*`; cleanup hanya di database test; 0 sisa |
| Concurrency A–F | 7 pass, 0 fail. **D: kedua request sukses (double apply) — gap terkonfirmasi** |
| HTTP E2E | 12 pass, 0 fail |
| Backend unit | 174 pass, 0 fail |
| Frontend | 198 pass, 0 fail; typecheck + build lulus |
| Backend typecheck + build + `prisma validate` | lulus |
| Audit `wpc` | jumlah baseline sama, 0 baris baru, 0 `TEST-*`, 0 user test |
| Database test | dihapus; `wpc` tetap ada |

Keputusan yang belum diambil: tabel idempotency dengan unique global
(Alternatif 2). Tanpa itu, Stage 2 tidak boleh diklaim memiliki jaminan
idempotency global.

Rencana awal dipertahankan di bawah sebagai catatan desain.

## 1. Ringkasan temuan konfigurasi testing

| Pemeriksaan | Temuan |
|---|---|
| Script backend | `"test": "tsx --test tests/*.test.ts"` menjalankan semua test, termasuk yang menulis database |
| Prisma datasource | `url = env("DATABASE_URL")`; tidak ada URL test terpisah |
| `.env` backend | hanya `.env` dan `.env.example`; tidak ada `.env.test` |
| PrismaClient | singleton `backend/src/lib/prisma.ts`: `new PrismaClient()` saat import |
| Dependency injection | tidak ada. Route mengimpor singleton langsung, tidak menerima client |
| App factory | `backend/src/app.ts` mengekspor `app` Express tanpa listen; `server.ts` yang listen dan start backup scheduler |
| HTTP test | pola sudah ada di `tests/collectPlanRoute.test.ts`: `app.listen(0)`, `fetch`, JWT |
| Supertest | tidak terpasang |
| Guard database | tidak ada. 11 file test menulis `process.env.DATABASE_URL ??= '...wpc?schema=public'`, sehingga default-nya database operasional |
| Database test | tidak ada yang terverifikasi |
| Frontend test | `tsx --test tests/*.test.ts`, 34 file, mayoritas pemeriksaan statis; tidak ada browser E2E |
| Playwright/Cypress | tidak terpasang |

Kesimpulan:

- Test database **tidak dapat** dijalankan sekarang. Targetnya akan tetap
  `wpc` schema `public`.
- HTTP E2E endpoint adjustment **belum bisa** dijalankan tanpa database, karena
  route memakai singleton Prisma tanpa injection.
- Uji konkurensi nyata **wajib** database PostgreSQL terpisah, bukan mock.

## 2. Arsitektur testing yang diusulkan

### Lapisan 1 — Unit murni (sudah aman)

Tanpa koneksi database. Contoh: `tests/stockAdjustment.test.ts`,
`tests/stock.test.ts`, parser frontend.

Cocok untuk: rumus delta, guard negatif, signature idempotency, status stok,
validasi input UI.

Tidak membuktikan: race, row lock, rollback transaksi, unique constraint.

### Lapisan 2 — HTTP E2E dengan database terisolasi

Memanfaatkan `app.ts` yang sudah mengekspor Express app:

```ts
const server = app.listen(0, '127.0.0.1')
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
```

Login tidak perlu UI. Buat token JWT dengan secret test dan user fixture di
database test. Panggil `POST /api/inventory/adjustment` memakai `fetch`.

Prasyarat: `DATABASE_URL` sudah menunjuk database `wpc_test_*` sebelum modul
Prisma di-import (pola dynamic import yang sudah dipakai test repo).

### Lapisan 3 — Concurrency dua koneksi

Dua `PrismaClient` independen (dua pool koneksi) ke database test yang sama.
Jalankan dua request HTTP bersamaan dengan `Promise.allSettled`, atau dua
transaksi Prisma langsung bila menguji primitif.

Wajib database nyata. Tidak boleh disimpulkan dari mock.

### Lapisan 4 — UI E2E (opsional, perlu persetujuan)

Browser test untuk input kosong, filter, dan pesan error. Browser otomasi belum
terpasang. Opsi:

1. Tambah Playwright (dependency baru, perlu persetujuan).
2. Tetap pakai test statis + unit parser (kondisi sekarang).

Rekomendasi: tunda Playwright. Test statis sudah mengunci invariant penting
(`parsePhysicalCount`, pending dari seluruh data, key lifecycle).

### Dependency injection

Saat ini tidak ada. Tiga opsi:

| Opsi | Perubahan | Dampak |
|---|---|---|
| A. Env + dynamic import (tanpa refactor) | Tidak ada perubahan source produksi | Cukup untuk HTTP E2E dan concurrency; risiko salah URL dikurangi guard |
| B. `createPrismaClient(url)` + `createApp(deps)` | Refactor `lib/prisma.ts`, `app.ts`, dan route yang memakai singleton | Test bisa inject client; perubahan menyentuh banyak file |
| C. Service layer `applyAdjustment(client, input)` | Ekstrak logika route ke service | Paling mudah dites termasuk fault injection; refactor sedang |

Rekomendasi: **A untuk verifikasi Stage 2**, C bila nanti butuh uji rollback
paksa. B tidak perlu untuk satu endpoint.

## 3. Menjamin database test terisolasi

### Aturan

1. Nama database test wajib `wpc_test_<run-id>` dan bukan `wpc`.
2. Host `127.0.0.1`/`localhost`, port non-produksi bila memungkinkan.
3. Tidak memakai schema `public` milik database `wpc`.
4. Tidak memakai schema percobaan `wpc_audit`.
5. Database dibuat hanya setelah persetujuan pengguna.
6. Tidak ada seed dari database operasional. Fixture dibuat oleh test.
7. Setelah selesai, database test dihapus hanya dengan persetujuan pengguna.

### Guard wajib sebelum test DB

Modul `tests/helpers/requireTestDb.ts` (belum dibuat):

```ts
// pseudocode
const url = process.env.DATABASE_URL ?? ''
const name = new URL(url).pathname.replace(/^\//, '')
if (process.env.WPC_TEST_DB !== '1') throw new Error('WPC_TEST_DB=1 wajib')
if (!name.startsWith('wpc_test_')) throw new Error(`Bukan database test: ${name}`)
if (name === 'wpc') throw new Error('Database operasional dilarang')
// setelah connect:
const [{ current_database }] = await prisma.$queryRaw`SELECT current_database()`
if (current_database !== name) throw new Error('Database aktual tidak cocok')
```

Guard dipanggil di `before()` setiap test DB. Test gagal cepat, bukan menulis.

### Perubahan pemanggilan test (perlu persetujuan)

Saat ini 11 file menulis default `??= '...wpc?schema=public'`. Rencana:

- Hapus default public dari semua test DB.
- Ganti dengan `requireTestDb()`.
- Pisahkan folder: `tests/unit/*.test.ts` (aman) dan `tests/db/*.test.ts`
  (wajib database test).
- Script: `test` = unit saja; `test:db` = DB dengan guard.
- `.env.test` berisi `DATABASE_URL` database test, bukan operasional.

Tanpa perubahan ini, `npm test` tetap berbahaya.

## 4. Skenario concurrency

Database: test terisolasi. Fixture: satu StockItem awal `store = 100`,
`LedgerEntry` dan `AuditLog` dihitung relatif terhadap snapshot sebelum skenario.

Setiap skenario memeriksa: saldo akhir, jumlah ledger, jumlah audit, nilai
adjustment tercatat, dan konsistensi `balance` ledger terakhir = `StockItem.store`.

### A. Dua adjustment bersamaan, StockItem sama

- Request 1: `newStore: 120`; request 2: `newStore: 80`; tanpa key.
- Jalankan bersamaan.
- Harapan: keduanya sukses berurutan oleh row lock. Delta dihitung dari saldo
  terbaru, bukan saldo awal yang sama.
- Saldo akhir: 80.
- Ledger: +1 (delta +20, balance 120) dan +1 (delta −40, balance 80).
- Audit: +2.
- Konsistensi: jumlah delta ledger = 80 − 100 = −20.
- Gagal bila kedua delta dihitung dari 100 (saldo akhir 180 atau 60), atau ledger
  tidak cocok dengan saldo.

### B. Dua request, key sama, payload sama

- Keduanya `newStore: 120`, `idempotencyKey: K`.
- Jalankan bersamaan.
- Harapan: satu sukses, satu `409 DUPLICATE_SAME_OPERATION`.
- Ledger: +1. Audit: +1. Saldo: 120.

### C. Dua request, key sama, payload berbeda

- Request 1: `newStore: 120`, key K. Request 2: `newStore: 130`, key K.
- Harapan: satu sukses, satu `409 IDEMPOTENCY_CONFLICT`.
- Ledger: +1. Audit: +1. Saldo mengikuti request yang menang.

### D. Key sama untuk dua Part Number berbeda

- Part P1 `newStore: 120`, Part P2 `newStore: 220`, key K sama, bersamaan.
- Perilaku sekarang yang diperkirakan: keduanya bisa sukses karena row lock
  berbeda dan tidak ada unique constraint global.
- Ledger: +2. Audit: +2.
- Ini **cacat yang diketahui**. Test harus gagal atau ditandai expected-fail
  sampai tabel idempotency unik dibuat.
- Wajib diperbaiki sebelum operasional bila client dapat mengirim key yang sama
  lintas part (bug client atau retry antrean).

### E. Request sukses, respons jaringan hilang, lalu retry

- Kirim `newStore: 120`, key K. Biarkan commit, abaikan respons.
- Kirim ulang payload sama, key K.
- Harapan: `409 DUPLICATE_SAME_OPERATION`; ledger tetap +1; saldo 120.
- Frontend memperlakukan 409 ini sebagai sukses.
- Bila backend tidak bisa membuktikan operasi sama, harus `IDEMPOTENCY_CONFLICT`.

### F. Satu transaksi gagal saat transaksi lain berjalan

Dua varian:

1. **Gagal sebelum movement**: request `qty` melebihi stok → 400; tidak ada
   ledger/audit; saldo tidak berubah.
2. **Gagal setelah movement**: perlu titik injeksi. Tanpa hook/DI, tidak bisa
   dipaksa lewat HTTP. Opsi:
   - Uji primitif transaksi di test DB: update stok, lempar error, pastikan
     rollback.
   - Atau ekstrak service dengan parameter hook test-only (perlu persetujuan).

Harapan: transaksi rollback penuh. Tidak ada stok berubah tanpa ledger, tidak ada
ledger tanpa audit.

### Catatan race yang tidak bisa diuji via mock

`SELECT ... FOR UPDATE`, visibilitas audit setelah commit, dan rollback hanya
terbukti dengan dua koneksi PostgreSQL nyata.

## 5. Skenario HTTP E2E

Prasyarat: database test terisolasi, `app.listen(0)`, token JWT test.

| # | Skenario | Harapan |
|---|---|---|
| 1 | Admin `newStore` valid | 200, stock dan ledger benar, audit tercatat |
| 2 | Leader | 403, tidak ada ledger/audit |
| 3 | Operator | 403, tidak ada ledger/audit |
| 4 | Body invalid (partNumber kosong, newStore negatif/pecahan) | 422/400, tidak ada perubahan |
| 5 | Hasil akhir negatif (`qty` terlalu besar) | 400, tidak ada ledger |
| 6 | `newStore` sama dengan saldo | 400, tidak ada ledger/audit |
| 7 | Dua request key sama, payload sama (berurutan) | 200 lalu 409 same-operation, ledger +1 |
| 8 | Key sama, payload beda | 409 conflict, ledger +1 |
| 9 | Part tidak ditemukan | 404, tanpa tulisan |
| 10 | Adjustment valid untuk 3 part | 3 respons sukses, audit per part, saldo per part |

### UI (tanpa browser, sekarang)

Test statis/unit yang sudah ada dan wajib dipertahankan:

- Input kosong invalid, nol eksplisit valid.
- Pending changes dari seluruh data, bukan filter.
- Key per operasi, retry memakai key sama, edit membuang key.
- 409 hanya sukses untuk `DUPLICATE_SAME_OPERATION`.
- Pesan gagal/sukses per Part Number.

### UI browser (opsional, perlu persetujuan)

Bila Playwright disetujui:

1. Login Admin, buka `/inventory/baseline`.
2. Isi satu part, filter sampai baris tersembunyi, pastikan pending tetap terlihat
   dan tersimpan.
3. Kosongkan input, tombol simpan disabled dan error tampil.
4. Simulasikan 403/409 lewat route interception, pastikan pesan benar.

## 6. Evaluasi idempotency

### Kondisi sekarang

- Key disimpan di teks `AuditLog.detail` sebagai `idem:<key>` dan
  `sig:<store|qty>-<value>`.
- Dicek di dalam transaksi setelah `SELECT ... FOR UPDATE` pada StockItem.
- Tidak ada unique constraint.

| Kebutuhan | Status |
|---|---|
| Retry setelah sukses | Terpenuhi untuk part yang sama; dibuktikan signature |
| Dua koneksi, part sama | Terpenuhi karena row lock menyerialkan |
| Dua koneksi, part berbeda, key sama | **Tidak terjamin**; bisa dobel |
| Payload berbeda, key sama | Terdeteksi konflik untuk part sama |
| Performa | Query `contains` pada `AuditLog.detail` tanpa index; makin lambat seiring audit bertambah |
| Ketahanan | Key hanya ada di teks audit; tidak bisa di-query efisien |

### Alternatif 1 — tanpa perubahan schema

Pertahankan AuditLog. Mitigasi:

- Key wajib UUID dari client, satu key per logical save per part.
- Tolak key yang mengandung karakter aneh; batasi panjang.
- Frontend tidak memakai key sama lintas part.
- Dokumentasikan bahwa jaminan hanya per part.
- Tambah index tidak mungkin tanpa schema change; query tetap scan.

Kelebihan: tidak ada migration, tidak ada tabel baru, sudah berjalan.
Risiko: key lintas part bersamaan bisa dobel; audit membengkak; jaminan tidak
global.
Cocok bila key hanya berasal dari UI ini dan selalu unik per part.

### Alternatif 2 — tabel idempotency dengan unique global (rancangan)

```prisma
model IdempotencyRecord {
  key           String   @id
  partNumber    String
  signature     String
  status        String   @default("completed")
  ledgerEntryId String?  @unique
  createdAt     DateTime @default(now())
}
```

Alur:

1. Setelah row lock StockItem, `INSERT` key. `P2002` = key sudah ada.
2. Bila ada, baca record; cocokkan `partNumber` dan `signature`.
   - Cocok → 409 `DUPLICATE_SAME_OPERATION`.
   - Tidak cocok → 409 `IDEMPOTENCY_CONFLICT`.
3. Bila insert sukses, jalankan movement + ledger + audit + update record
   `ledgerEntryId` dalam transaksi yang sama.
4. Transaksi gagal → record ikut rollback, retry sah.

Kelebihan: unique global, cepat (primary key), aman lintas part, tidak bergantung
teks audit, mudah dibersihkan dengan TTL.
Risiko: migration baru; tabel bertambah; perlu strategi retensi; deploy harus
menjalankan migration dengan persetujuan; key tanpa TTL bisa menumpuk.
Transisi: deploy migration aditif → route menulis record untuk request ber-key →
data lama tidak perlu backfill → hapus pembacaan AuditLog setelah verifikasi.
Dampak data: tidak mengubah saldo/ledger. Dampak performa: satu insert + satu
update per request ber-key.

### Rekomendasi

- Untuk operasional dengan UI ini: Alternatif 1 cukup **hanya jika** key dijamin
  unik per part dan lintas part tidak pernah dikirim bersamaan.
- Untuk jaminan penuh: Alternatif 2. Perlu persetujuan schema dan migration.
- Jangan mencampur: selama belum disetujui, Stage 2 tetap Verification Pending.

## 7. Perintah pengujian aman

### Sekarang (tanpa database)

```powershell
cd backend
npm run typecheck
npm run build
npx prisma validate
npx tsx --test tests/stockAdjustment.test.ts

cd ../frontend
npm run typecheck
npm run build
npm test
```

Jangan jalankan `npm test` di backend selama script masih memuat test DB.

### Setelah database test disetujui dan guard terpasang

```powershell
# 1. Preflight: pastikan target bukan database operasional
$env:WPC_TEST_DB = '1'
$env:DATABASE_URL = 'postgresql://postgres:<pw>@127.0.0.1:5432/wpc_test_<runid>?schema=public'
npx tsx tests/helpers/printTestDb.ts   # SELECT current_database(); harus wpc_test_<runid>

# 2. Jalankan hanya suite DB
npm run test:db

# 3. Setelah selesai: hapus database test hanya dengan persetujuan pengguna
```

`printTestDb.ts` dan `test:db` belum ada; dibuat setelah persetujuan.

## 8. Bukti yang diperlukan untuk menyatakan lulus

Stage 2 boleh dinyatakan **Verified** hanya bila semua ada:

1. Guard database test membuktikan `current_database()` = `wpc_test_*`.
2. Skenario A–F dijalankan dengan dua koneksi nyata; hasil sesuai tabel harapan.
3. Skenario D lulus, atau keputusan tertulis menerima batasan Alternatif 1.
4. HTTP E2E 1–10 lulus.
5. Test frontend safety lulus; typecheck/build/validate lulus.
6. Saldo dan ledger konsisten di setiap skenario.
7. Tidak ada perubahan pada database `wpc` schema `public` (audit read-only
   sebelum dan sesudah).
8. Laporan test mencatat perintah, hasil, dan test yang dilewati.

Tanpa bukti di atas, status tetap **Implementation Complete — Verification
Pending**.

## 9. Persetujuan yang dibutuhkan dari pengguna

1. Membuat database test `wpc_test_*` (dan menghapusnya setelah selesai).
2. Menghapus default `DATABASE_URL` public dari 11 file test dan menambah guard.
3. Memisahkan test unit dan test DB (`test` vs `test:db`).
4. Opsional: Playwright untuk UI E2E.
5. Opsional: tabel `IdempotencyRecord` + migration.
6. Opsional: refactor service/dependency injection untuk fault injection.

Belum ada keputusan yang diambil otomatis. Stage 3 dan Stage 4 tidak dimulai.
