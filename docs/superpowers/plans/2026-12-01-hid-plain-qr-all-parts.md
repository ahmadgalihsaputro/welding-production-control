# HID QR Polos → Antrian Semua Part Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** QR polos hasil cetak aplikasi langsung masuk antrian lewat scanner HID, tanpa prefix atau login per scan, untuk semua jenis part.

**Architecture:** Frontend HID mengenali payload JSON cepat dan menandai request `source: 'hid'`. Backend memakai principal sesi login tanpa pairing untuk HID, lalu memakai satu jalur collect atomik untuk semua tipe part. Schema antrian diperluas ke semua kategori part; SSE dan UI mengikuti tipe baru.

**Tech Stack:** TypeScript, Express, Prisma/PostgreSQL, React/Vite, Node test runner via `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-01-hid-plain-qr-all-parts-design.md`

## Global Constraints

- Workspace utama: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Database: `postgresql://postgres:123456@localhost:5432/wpc?schema=public`.
- Layanan normal: backend `http://127.0.0.1:4000/api`, frontend `http://127.0.0.1:5173/`.
- Dilarang memakai `wpc_audit`, worktree/branch trial, port `4100`, port `5273`, atau skrip probe baru di temp.
- Dilarang push/upload ke GitHub. Commit lokal boleh.
- TDD wajib: test gagal dulu, lalu implementasi minimal.
- Commit per task. Review task sebelum task berikutnya mulai.
- Frontend suite penuh memiliki 12 failure `.js` module-not-found yang sudah ada. Pakai targeted tests + typecheck + build.
- Jangan klaim scanner atau kamera fisik; verifikasi lewat test dan endpoint.

## Review Focus

- QR JSON polos yang diketik cepat harus jadi satu scan; ketikan lambat tidak boleh jadi scan → Task 1 `scannerHid.test.ts`.
- `source: 'hid'` dengan token sesi harus lolos tanpa pairing dan audit `source=hid` → Task 2 `scanAuth.test.ts`, `scanProcess.test.ts`.
- `source: 'hid'` tanpa token dan tanpa pairing harus tetap 403 → Task 2 `scanAuth.test.ts`.
- Scan ulang `kanbanId` yang sama harus 409 tanpa `QueueItem` kedua → Task 3 `scanCollect.test.ts`.
- QR lama tanpa `kanbanId` dan QR `preview` harus tetap 422 → Task 3 jalankan `backend/tests/scan.test.ts` beserta `scanCollect.test.ts`.

---

### Task 1: HID menerima QR JSON polos

**Files:**
- Modify: `frontend/src/lib/scannerHid.ts`
- Modify: `frontend/src/lib/inventoryApi.ts`
- Modify: `frontend/src/hooks/useGlobalScanReceiver.ts`
- Modify: `frontend/tests/scannerHid.test.ts`
- Create: `frontend/tests/scanHidApi.test.ts`

**Interfaces:**
- Consumes: `createHidScanner(options)` yang sudah ada.
- Produces: raw JSON QR dikirim sebagai `scanKanban({ code: raw, source: 'hid' })`.
- Produces: `scanKanban(input: { code: string; source?: 'hid'; pairingCode?: string; idempotencyKey?: string })`.

- [ ] **Step 1: Write the failing tests**

Tambah ke `frontend/tests/scannerHid.test.ts`:

```ts
test('fast JSON QR and Enter emits one scan', () => {
  const scans: string[] = []
  const ends: boolean[] = []
  const payload = '{"version":1,"kanbanId":"KANBAN-12345","partNumber":"5220BA42"}'
  const scanner = createHidScanner({
    now: () => 1000,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: (committed) => ends.push(committed),
  })
  for (const character of payload) scanner.handleKeyDown(key(character))
  scanner.handleKeyDown(key('Enter'))
  assert.deepEqual(scans, [payload])
  assert.deepEqual(ends, [true])
})

test('slow JSON characters do not scan', () => {
  let now = 1000
  const scans: string[] = []
  const payload = '{"version":1,"kanbanId":"KANBAN-12345"}'
  const scanner = createHidScanner({
    now: () => now,
    onScan: (code) => scans.push(code),
    onCandidateStart: () => {},
    onCandidateEnd: () => {},
  })
  for (const character of payload) {
    scanner.handleKeyDown(key(character))
    now += 60
  }
  scanner.handleKeyDown(key('Enter'))
  assert.deepEqual(scans, [])
})
```

Buat `frontend/tests/scanHidApi.test.ts` dengan stub `localStorage`, stub `globalThis.fetch`, token `token-123`, lalu:

```ts
await scanKanban({ code: '{"version":1,"kanbanId":"KANBAN-12345"}', source: 'hid' })
const body = JSON.parse(String(calls[0].init?.body))
assert.equal(body.source, 'hid')
assert.equal(body.code, '{"version":1,"kanbanId":"KANBAN-12345"}')
assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), 'Bearer token-123')
```

- [ ] **Step 2: Run tests to verify they fail**

Run dari root repo:

```bash
backend/node_modules/.bin/tsx --test frontend/tests/scannerHid.test.ts frontend/tests/scanHidApi.test.ts
```

Expected: JSON tests FAIL karena scanner tidak emit; `scanHidApi` FAIL karena `source` tidak diterima atau tidak dikirim.

- [ ] **Step 3: Implement HID JSON candidate**

Di `frontend/src/lib/scannerHid.ts`:
- Tambah konstanta `JSON_START = '{"'` dan `JSON_PATTERN = /^\{[\s\S]*\}$/`.
- Perluas `isViable` agar menerima prefix `JSON_START` dan kelanjutan apa pun selama diawali `JSON_START`.
- Mulai kandidat pada `'{'`, commit pada `'{"'`.
- Saat `Enter`, terima buffer jika `SCAN_PREFIX_PATTERN.test(buffer)` atau `buffer.startsWith(JSON_START) && JSON_PATTERN.test(buffer)`, dengan `buffer.length >= HID_MIN_CODE_LENGTH`.

Di `frontend/src/lib/inventoryApi.ts`, tambahkan `source?: 'hid'` ke parameter `scanKanban`.

Di `frontend/src/hooks/useGlobalScanReceiver.ts`, kirim `source: raw.startsWith('{"') ? 'hid' : undefined` pada pemanggilan `scanKanban`.

- [ ] **Step 4: Run tests to verify they pass**

```bash
backend/node_modules/.bin/tsx --test frontend/tests/scannerHid.test.ts frontend/tests/scanHidApi.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/scannerHid.ts frontend/src/lib/inventoryApi.ts frontend/src/hooks/useGlobalScanReceiver.ts frontend/tests/scannerHid.test.ts frontend/tests/scanHidApi.test.ts
git commit -m "feat: accept plain JSON QR from HID scanner"
```

---

### Task 2: Backend menerima scan HID tanpa pairing

**Files:**
- Modify: `backend/src/routes/scan.ts`
- Modify: `backend/src/middleware/scanAuth.ts`
- Modify: `backend/src/lib/scanProcess.ts`
- Modify: `backend/tests/scanAuth.test.ts`
- Modify: `backend/tests/scanProcess.test.ts`

**Interfaces:**
- Consumes: `source: 'hid'` dari Task 1.
- Produces: `POST /api/scan` menerima body `{ code, source?: 'hid', pairingCode?, idempotencyKey? }`.
- Produces: `ProcessScanInput.pairingCode?: string`.

- [ ] **Step 1: Write the failing tests**

Di `backend/tests/scanAuth.test.ts`, tambah:

```ts
test('authenticated HID scan without pairing uses user principal and no device lookup', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: (req) => {
      req.user = { id: 'user-1', name: 'Operator', role: 'operator_assy' }
    },
    requireScanRole: () => {},
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const req = {
    headers: { authorization: 'Bearer valid' },
    body: { code: '{"version":1,"kanbanId":"KANBAN-12345"}', source: 'hid' },
  }
  const nextCalls: number[] = []
  middleware(req, createFakeRes(), () => { nextCalls.push(1) })
  await flush()
  assert.equal(deviceLookups, 0)
  assert.equal(req.scanPrincipal?.kind, 'user')
  assert.equal(req.scanPrincipal?.source, 'hid')
  assert.equal(req.scanPrincipal?.scannerDeviceId, undefined)
  assert.equal(req.scanDeviceName, 'HID')
  assert.equal(nextCalls.length, 1)
})

test('HID source without token still requires pairing', async () => {
  let deviceLookups = 0
  const middleware = createScanAuth({
    authenticateUser: () => { throw new Error('must not run') },
    requireScanRole: () => { throw new Error('must not run') },
    findDeviceByPairingCode: async () => { deviceLookups += 1; return null },
  })
  const fakeRes = createFakeRes()
  const req = { headers: {}, body: { code: '{"version":1}', source: 'hid' } }
  middleware(req, fakeRes, fakeNext)
  assert.equal(fakeRes.statusCode, 403)
  assert.equal(deviceLookups, 0)
})
```

Di `backend/tests/scanProcess.test.ts`, tambah test dengan principal user `source: 'hid'`, `pairingCode: undefined`, `rawCode` JSON, `updateLastSeen` menghitung pemanggilan. Assert `outcome.ok === true` dan `updateLastSeen` tidak dipanggil.

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd backend && node_modules/.bin/tsx --test tests/scanAuth.test.ts tests/scanProcess.test.ts
```

Expected: FAIL pada penolakan pairing / device lookup.

- [ ] **Step 3: Implement HID auth path**

Di `backend/src/routes/scan.ts`, tambahkan `source: z.enum(['hid']).optional()` ke `scanSchema` dan kirim `pairingCode: req.scanPairingCode` tanpa `!`.

Di `backend/src/middleware/scanAuth.ts`:
- Baca `source === 'hid'` dari body.
- Pada cabang Authorization yang valid, jika HID tanpa prefix dan tanpa body pairing, buat `ScanUserPrincipal` dengan `source: 'hid'`, tanpa `scannerDeviceId`, set `req.scanPairingCode = undefined`, `req.scanDeviceName = 'HID'`, lalu `next()`.
- Jangan ubah cabang prefix `SCN-` dan cabang tanpa token.

Di `backend/src/lib/scanProcess.ts`:
- Ubah `ProcessScanInput.pairingCode` menjadi opsional.
- Izinkan `selection.code === null` hanya jika `input.source === 'hid'` dan `principal.kind === 'user'`; konflik prefix/body tetap ditolak.
- Panggil `deps.updateLastSeen` hanya jika `principal.scannerDeviceId` ada.

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd backend && node_modules/.bin/tsx --test tests/scanAuth.test.ts tests/scanProcess.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/routes/scan.ts backend/src/middleware/scanAuth.ts backend/src/lib/scanProcess.ts backend/tests/scanAuth.test.ts backend/tests/scanProcess.test.ts
git commit -m "feat: accept authenticated HID scans without pairing"
```

---

### Task 3: Schema dan backend semua part masuk collect queue

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: migrasi Prisma generated
- Modify: `backend/src/lib/scan.ts`
- Modify: `backend/src/lib/queue.ts`
- Modify: `backend/src/lib/scanAccess.ts`
- Modify: `backend/src/lib/scanPending.ts`
- Modify: `backend/src/lib/scanProcess.ts`
- Modify: `backend/src/lib/scanEvents.ts`
- Modify: `backend/tests/scanCollect.test.ts`
- Modify: `backend/tests/scanPending.test.ts`

**Interfaces:**
- Consumes: payload QR dengan `partType` dari semua kategori.
- Produces: `QueueType` = `Assy | Sub_Assy | Press_Part | Child_Part | Bolt | Nut`.
- Produces: `ScanEvent.destination` = `supplier | assy | sub-assy | part`.
- Produces: `ScanPendingCounts.part`.

- [ ] **Step 1: Write the failing tests**

Di `backend/tests/scanCollect.test.ts`, gunakan `createFixture(planPcs, partType)` dengan `partType` default `'Assy'`, lalu tambah test table untuk `['Assy','Sub_Assy','Press_Part','Child_Part','Bolt','Nut']`. Untuk tiap tipe:
- payload memakai `partType` tersebut,
- `createProductionScanRequest(...)` mengembalikan `result.ok === true`,
- `QueueItem.type === partType`,
- `productionRequest.count === 0`,
- `event.outcome` sesuai plan status.

Tambah test duplicate untuk `Press_Part`: scan dua kali dengan `kanbanId` sama → kedua `status === 409`, jumlah `QueueItem` tetap 1.

Di `backend/tests/scanPending.test.ts`, tambah assert bahwa `getScanPendingCounts` mengembalikan `part` dan menghitung queue item tipe `Press_Part`.

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd backend && node_modules/.bin/tsx --test tests/scanCollect.test.ts tests/scanPending.test.ts tests/scan.test.ts
```

Expected: FAIL karena enum/validator belum menerima tipe baru.

- [ ] **Step 3: Extend enum and route all production scans through collect**

Di `backend/prisma/schema.prisma`, ubah:

```prisma
enum QueueType {
  Assy
  Sub_Assy
  Press_Part
  Child_Part
  Bolt
  Nut
}
```

Jalankan dari `backend`:

```bash
npx prisma migrate dev --name extend_queue_type_all_parts
npx prisma generate
```

Di backend:
- `kanbanBarcodeSchema.partType`, `getKanbanPartType`, `ScanPartType`, dan `resolveKanbanScanCode` menerima keenam tipe.
- Hapus pembatasan `part.type !== 'Assy' && part.type !== 'Sub_Assy'`.
- Semua tipe produksi memanggil jalur collect; hapus cabang `ProductionRequest` dari `createProductionScanRequest`.
- `AssyCollectInput` dan `createCollectQueueItem` memakai `partType` dari QR, bukan literal `'Assy'`.
- Audit memakai `Scan collect ${partType} · ${partNumber}` dan `type: partType`.
- `ScanEvent.destination`: `Assy → assy`, `Sub_Assy → sub-assy`, selain itu → `part`.
- `getScanPendingCounts` menambah `part`; `getLatestScanEvent` memasukkan queue item tipe baru.

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd backend && node_modules/.bin/tsx --test tests/scanCollect.test.ts tests/scanPending.test.ts tests/scan.test.ts backend/tests/scanProcess.test.ts
cd backend && npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/prisma backend/src backend/tests
git commit -m "feat: queue every scanned part type through collect"
```

Review schema diff sebelum commit: migrasi hanya menambah enum value, tidak mengubah data lama.

---

### Task 4: Frontend mengenali tipe part baru

**Files:**
- Modify: `frontend/src/types/index.ts`
- Modify: `frontend/src/lib/productionApi.ts`
- Modify: `frontend/src/lib/kanbanBarcode.ts`
- Modify: `frontend/src/lib/dashboardScanState.ts`
- Modify: `frontend/src/components/dashboard/ScanQueueStatus.tsx`
- Modify: `frontend/src/hooks/useGlobalScanReceiver.ts`
- Modify: `frontend/src/pages/production/ProductionQueuePage.tsx`
- Create: `frontend/tests/queueTypeMapping.test.ts`

**Interfaces:**
- Consumes: backend `QueueType` baru dan `destination: 'part'`.
- Produces: UI `QueueType` = `Assy | Sub Assy | Press Part | Child Part | Bolt | Nut`.

- [ ] **Step 1: Write the failing test**

Buat `frontend/tests/queueTypeMapping.test.ts`:

```ts
test('toApiType and toUiType round-trip every part type', () => {
  const pairs = [
    ['Assy', 'Assy'],
    ['Sub Assy', 'Sub_Assy'],
    ['Press Part', 'Press_Part'],
    ['Child Part', 'Child_Part'],
    ['Bolt', 'Bolt'],
    ['Nut', 'Nut'],
  ] as const
  for (const [ui, api] of pairs) {
    assert.equal(toApiType(ui), api)
    assert.equal(toUiType(api), ui)
  }
})

test('barcode parser accepts new part types', () => {
  const parsed = parseKanbanBarcode(JSON.stringify({
    version: 1,
    kanbanId: 'KANBAN-12345',
    partNumber: '5220BA42',
    line: 'Robot G',
    qty: 20,
    operator: 'Operator',
    shift: 1,
    model: 'M1',
    storeLocation: 'STORE',
    kanbanType: 'KD',
    partType: 'Press_Part',
    process: 'PRESS',
    nextProcess: 'WELD',
  }))
  assert.ok(parsed)
  assert.equal(scannedKanbanFromPayload('code', parsed!).type, 'Press Part')
})
```

`toUiType` saat ini private; ekspor fungsi itu sebagai bagian task ini.

- [ ] **Step 2: Run test to verify it fails**

```bash
backend/node_modules/.bin/tsx --test frontend/tests/queueTypeMapping.test.ts
```

Expected: FAIL karena type baru belum ada.

- [ ] **Step 3: Implement UI mapping**

- `frontend/src/types/index.ts`: perluas `QueueType` keenam nilai UI.
- `frontend/src/lib/productionApi.ts`: definisikan `ApiQueueType`, ekspor `toUiType`, dan ganti semua `type: 'Assy' | 'Sub_Assy'` dengan `ApiQueueType`.
- `frontend/src/lib/kanbanBarcode.ts`: terima keenam `partType` dan petakan ke UI type memakai aturan yang sama.
- `frontend/src/lib/dashboardScanState.ts`: tambah `destination: 'part'` dan `pending.part`.
- `frontend/src/components/dashboard/ScanQueueStatus.tsx`: tambah kartu "Scan Part" dan label `part: 'Part'`.
- `frontend/src/hooks/useGlobalScanReceiver.ts`: pesan sukses untuk `destination === 'part'` menjadi "Antrian Produksi".
- `frontend/src/pages/production/ProductionQueuePage.tsx`: lengkapi `copy` untuk type baru dengan title generik dan `productionPath: '/production/allocation'`.

- [ ] **Step 4: Run tests and checks**

```bash
backend/node_modules/.bin/tsx --test frontend/tests/queueTypeMapping.test.ts frontend/tests/scannerHid.test.ts frontend/tests/scanHidApi.test.ts
cd frontend && npm run typecheck && npm run build
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src frontend/tests
git commit -m "feat: show all scanned part types in frontend"
```

---

### Task 5: Verifikasi akhir dan handoff

**Files:**
- Modify: `docs/superpowers/handoffs/2026-12-01-hid-plain-qr-all-parts.md` (create)

**Interfaces:**
- Consumes: semua task sebelumnya.

- [ ] **Step 1: Run all targeted backend tests**

```bash
cd backend && npm test
```

Expected: PASS. Jika failure lama di luar file scan muncul, catat sebagai pre-existing; jangan sembunyikan.

- [ ] **Step 2: Run frontend targeted tests and build**

```bash
cd frontend && npm run typecheck && npm run build
backend/node_modules/.bin/tsx --test frontend/tests/scannerHid.test.ts frontend/tests/scanHidApi.test.ts frontend/tests/queueTypeMapping.test.ts
```

Expected: PASS.

- [ ] **Step 3: Service smoke**

Pastikan backend `http://127.0.0.1:4000/api/health` dan frontend `http://127.0.0.1:5173/` merespons. Jangan klaim scan fisik; catat bahwa verifikasi hardware belum tersedia.

- [ ] **Step 4: Write handoff**

Catat commit, status test, batas audit HID, dan langkah uji scanner fisik oleh user.

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/handoffs/2026-12-01-hid-plain-qr-all-parts.md
git commit -m "docs: record HID plain QR verification"
```
