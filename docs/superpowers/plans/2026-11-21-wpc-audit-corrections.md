# Koreksi Audit WPC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Terapkan tiga koreksi audit: waktu mutasi stok supplier, guard tombol jadwal, dan proteksi dasar backend.

**Architecture:** Mutasi stok diputuskan oleh helper murni yang dipakai jalur scan dan close. UI jadwal memakai helper `hasRole` yang sudah ada. Proteksi backend memakai `express-rate-limit` dan daftar origin CORS dari env.

**Tech Stack:** TypeScript, Express 4, Prisma/Postgres, React 18, Vite, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-21-wpc-audit-corrections-design.md`

## Global Constraints

- Branch `wpc-p1-p3-audit-fixes`, HEAD awal `78941f0`. Tidak push atau merge.
- Semua uji database memakai schema `wpc_audit`. Tidak menulis ke `public`.
- TDD: test harus terlihat gagal sebelum kode ditulis.
- UI memakai komponen dan pola `hasRole` yang sudah ada di menu lain.
- Hardware tetap `BLOCKED`; tidak ada klaim pengujian fisik.

## Review Focus

- Close supplier dua kali tidak boleh memotong stok dua kali → test helper `stockMovementForRequest` phase `close` dengan status `received` lalu `received`.
- Request lama dengan `stockMovedAtScan: true` tidak boleh dipotong lagi → test helper dengan flag tersebut.
- Request `receiving` manual tetap `Store In`, bukan `Supply Issue` → test helper untuk `destination != 'Supplier'`.
- Operator tidak melihat tombol hapus jadwal; admin dan leader melihatnya → verifikasi UI Edge per role.
- Rate limit aktif pada login/scan dan CORS menerima banyak origin → test parser CORS dan verifikasi HTTP 429.

---

### Task 1: Waktu mutasi stok supplier

**Files:**
- Modify: `backend/src/lib/materialScan.ts`
- Modify: `backend/src/lib/scan.ts:276-310`
- Modify: `backend/src/routes/material.ts:23-40,130-166`
- Modify: `backend/tests/materialScan.test.ts`
- Modify: `frontend/src/data/materialStockCopy.ts`
- Modify: `frontend/src/pages/material/SupplierQueuePage.tsx:125-146`
- Modify: `frontend/tests/materialStockCopy.test.ts`
- Modify: `docs/superpowers/specs/2026-11-21-wpc-p1-p3-conformance.md` (R8)
- Modify: `.superpowers/sdd/2026-11-21-wpc-p1-p3-conformance/progress.md`

**Interfaces:**
- Consumes: `applyStockMovement(tx, { partNumber, delta, type, reference, user })` dari `backend/src/lib/stock.ts`.
- Produces: `stockMovementForRequest(request, phase, nextStatus?)` mengembalikan `{ type: 'Supply Issue' | 'Store In'; delta: number } | null`.
- Consumes: `MaterialRequestRecord.destination` di frontend.

- [ ] **Step 1: Tulis test gagal untuk helper mutasi**

Tambah di `backend/tests/materialScan.test.ts`:
- `scan phase tidak pernah memindahkan stok supplier`.
- `close supplier memotong store sekali`: request `{ kind: 'receiving', destination: 'Supplier', boxes: 1, pcsPerBox: 300, stockMovedAtScan: false }`, phase `close`, status `received` → `{ type: 'Supply Issue', delta: -300 }`.
- `close request lama yang sudah dipotong saat scan tidak memotong lagi`: flag `true` → `null`.
- `close receiving manual tetap menambah stok`: destination `Supplier` diganti `Store`, `kind: 'receiving'` → `{ type: 'Store In', delta: 300 }`.
- `close status waiting tidak memindahkan stok`: phase `close`, status `waiting` → `null`.

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd backend && npm test -- --test-name-pattern="stok|mutasi|close" tests/materialScan.test.ts`
Expected: FAIL karena `stockMovementForRequest` belum ada.

- [ ] **Step 3: Implementasi helper di `backend/src/lib/materialScan.ts`**

Signature persis:
`export function stockMovementForRequest(request: { kind: string; destination: string; boxes: number; pcsPerBox: number; stockMovedAtScan: boolean }, phase: 'scan' | 'close', nextStatus?: string): { type: 'Supply Issue' | 'Store In'; delta: number } | null`

Aturan: phase `scan` selalu `null`; phase `close` hanya untuk status `received`/`completed`, dan `stockMovedAtScan` harus `false`; `destination === 'Supplier'` atau kind `request`/`pickup` → `Supply Issue` dengan delta negatif; kind `return`/`receiving`/`external` → `Store In` dengan delta positif.

- [ ] **Step 4: Jalankan test helper hingga hijau**

Run: `cd backend && npm test -- tests/materialScan.test.ts`
Expected: PASS.

- [ ] **Step 5: Ubah jalur scan dan close**

Di `scan.ts`: set `stockMovedAtScan: false`, hapus pemanggilan `applyStockMovement`, ubah teks audit dan default `note` menjadi "masuk antreian supplier". Di `material.ts`: ganti `movementType`/`movementDirection` dengan hasil `stockMovementForRequest` pada transaksi klaim status; hapus branch yang mengabaikan request supplier.

- [ ] **Step 6: Tulis test gagal untuk copy frontend**

Ubah `frontend/tests/materialStockCopy.test.ts`: test untuk request supplier dengan `stockMovedAtScan: false` dan `destination: 'Supplier'` harus mengandung "belum mengubah stok" dan "dikirim ke supplier"; test lama untuk scan request diperbarui ke "sudah dikurangi ... saat scan" hanya untuk flag `true`.

- [ ] **Step 7: Implementasi copy dan panggilannya**

Tambah `destination` ke input `stockCloseCopy`. Cabang supplier menghasilkan teks konfirmasi dan notifikasi sesuai Step 6. Teruskan `destination: request.destination` dari `SupplierQueuePage.tsx`.

- [ ] **Step 8: Update dokumen aturan**

R8 di spec dan catatan Task 5 di progress menyatakan stok dipotong saat admin menutup antreian supplier, bukan saat scan.

- [ ] **Step 9: Verifikasi penuh dan integration**

Run: `cd backend && npm test && npm run typecheck && npm run build`
Run: `cd frontend && ../backend/node_modules/.bin/tsx --test tests/*.test.ts && npm run typecheck && npm run build`
Verifikasi HTTP di schema `wpc_audit`: scan tidak mengubah `store`; close admin memotong sekali; close ulang ditolak.
Expected: semua hijau; `public` tidak berubah.

- [ ] **Step 10: Commit**

```bash
git add backend frontend docs .superpowers
git commit -m "fix(material): move supplier stock deduction to admin close"
```

---

### Task 2: Guard tombol jadwal

**Files:**
- Modify: `frontend/src/pages/production/SchedulePage.tsx:26,49-56`
- Test: verifikasi UI Edge manual per role

**Interfaces:**
- Consumes: `hasRole(...roles)` dari `useAuth()` di `frontend/src/contexts/AuthContext.tsx`.

- [ ] **Step 1: Verifikasi perilaku lama di UI**

Login `operator.assy`, buka `/production/schedule`, pastikan tombol `Hapus` masih muncul. Catat sebagai kondisi awal.

- [ ] **Step 2: Ubah guard**

Ambil `hasRole` dari `useAuth()`, hapus `isAdmin`, set `const isReadOnly = !hasRole('admin', 'leader')`. Jangan ubah markup tombol atau `Callout`.

- [ ] **Step 3: Verifikasi UI per role**

Dengan Edge: `operator.assy`, `operator.subassy`, `operator.both`, `management` tidak melihat tombol `Hapus`, `Simpan jadwal`, atau `Jalankan`. `admin` dan `leader` melihatnya. Halaman read-only memakai `Callout` yang sama seperti sebelum perubahan.

- [ ] **Step 4: Verifikasi frontend penuh**

Run: `cd frontend && npm run typecheck && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/production/SchedulePage.tsx
git commit -m "fix(schedule): align write controls with backend roles"
```

---

### Task 3: Proteksi dasar backend

**Files:**
- Modify: `backend/package.json`
- Modify: `backend/src/config/env.ts`
- Modify: `backend/src/app.ts`
- Create: `backend/src/lib/securityConfig.ts`
- Create: `backend/tests/securityConfig.test.ts`
- Modify: `backend/.env.example`

**Interfaces:**
- Consumes: `env.corsOrigin`, `env.nodeEnv` dari `backend/src/config/env.ts`.
- Produces: `parseCorsOrigins(value: string | undefined): string[] | true` dan `rateLimitConfig(value: string | undefined): { windowMs: number; max: number }`.

- [ ] **Step 1: Tulis test gagal untuk parser**

Test: `parseCorsOrigins(undefined)` → `['http://localhost:5173']`; `parseCorsOrigins('http://a, http://b')` → `['http://a','http://b']`; `rateLimitConfig(undefined)` → `{ windowMs: 900000, max: 100 }`; `rateLimitConfig('60000:5')` → `{ windowMs: 60000, max: 5 }`.

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `cd backend && npm test -- tests/securityConfig.test.ts`
Expected: FAIL karena modul belum ada.

- [ ] **Step 3: Implementasi parser dan konfigurasi env**

Buat `securityConfig.ts` sesuai signature di atas. Tambah `corsOrigins` dan `rateLimit` ke `env.ts` dengan default persis dari Step 1. Update `.env.example` dengan `CORS_ORIGINS` dan `RATE_LIMIT`.

- [ ] **Step 4: Pasang dependency dan middleware**

Run: `cd backend && npm install express-rate-limit@7 --save-exact`
Di `app.ts`: `app.use(cors({ origin: parseCorsOrigins(env.corsOrigin), credentials: true }))`. Pasang limiter khusus pada router `/api/auth` dan `/api/scan` sebelum route, dengan `windowMs` dan `max` dari `rateLimitConfig`.

- [ ] **Step 5: Verifikasi HTTP**

Dengan server schema `wpc_audit`: kirim 101 request `/api/auth/login` berturut-turut; respon ke-101 harus `429`. CORS dengan dua origin harus mengembalikan header `Access-Control-Allow-Origin` sesuai origin request.

- [ ] **Step 6: Verifikasi penuh**

Run: `cd backend && npm test && npm run typecheck && npm run build`
Expected: semua hijau.

- [ ] **Step 7: Commit**

```bash
git add backend
git commit -m "fix(security): add rate limit and configurable CORS origins"
```
