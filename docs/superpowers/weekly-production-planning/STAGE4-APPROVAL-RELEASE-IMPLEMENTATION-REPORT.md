# Stage 4 — Laporan Implementasi Approval & Release

Tanggal: 2026-12-16
Lingkup: perbaikan service/route Approval & Release Stage 4, kontrak frontend,
dan 21 test HTTP.
Tanpa commit, tanpa push, tanpa migration produksi.
Status Stage 4 tetap **NO-GO operasional**; gate `STAGE4_PERSIST_ACTIVATED = false`
tetap.

## 1. File yang diubah

| File | Perubahan |
|---|---|
| `backend/src/services/productionPlanning.service.ts` | approve: `include part`; shift readiness: alias S1/S2, blocker ambiguous/incomplete; release: row lock, idempotency per `releaseKey`, 409 untuk key berbeda, field part dari Master Data |
| `backend/src/routes/weeklyPlan.ts` | schema release menerima `releaseKey?` (alias `queuePrefix?`), mapping "already released" → 409 |
| `backend/tests/db/stage4ApprovalReleaseHttp.test.ts` | ditulis ulang: 21 skenario, fixture shift/overload nyata, cleanup berbasis id |
| `frontend/src/types/index.ts` | `WeeklyPlanReleaseInput.releaseKey?` |
| `frontend/src/lib/weeklyPlanApi.ts` | komentar kontrak `releaseKey`/`queuePrefix` dan 409 |
| `frontend/tests/weeklyPlanStage4ApprovalRelease.test.ts` | assertion tipe `releaseKey` dan alias legacy |

Tidak ada perubahan `prisma/schema.prisma` dan tidak ada migration baru.

## 2. Alur approve

1. Route memvalidasi body dengan Zod (`reason` opsional, min 10 karakter).
2. Service memuat plan beserta `lines.part`. Sebelumnya query tidak memuat
   relasi `part`, sehingga pembacaan `part.cycleTime` melempar `TypeError`.
3. `getActiveShift()` membaca `ShiftConfig` aktif:
   - nama `S1`/`Shift 1` dan `S2`/`Shift 2` dianggap sama;
   - lebih dari satu baris per shift → `SHIFT_CONFIG_AMBIGUOUS`;
   - `workHours <= 0` atau `operatorCount <= 0` → `SHIFT_CONFIG_INCOMPLETE`;
   - S1 `maxOvertimeMinutes != 200` → `SHIFT_CONFIG_MISMATCH`.
4. Plan dengan warning/blocker tidak bisa di-approve. `approvedOverload` di-set
   ke `hasOverload`.
5. Respons route: `{ ok, plan: { ..., approvedOverload } }`. Audit log
   `Weekly Production Plan approved`.

## 3. Alur release

```text
transaction
  SELECT ... FOR UPDATE pada WeeklyProductionPlan(planId)
  plan harus status 'approved'
  releaseBatch = request.releaseKey?.trim() || `REL-${Date.now()}`
  keyPrefix   = `${releaseBatch}:`

  jika ada hari dengan releaseKey LIKE `${releaseBatch}:%`
    → replay idempoten: createdQueueItems = 0, kembalikan detail lama

  jika ada hari lain dengan releaseKey NOT NULL
    → error "already released" (route 409), A-09

  ambil hari dengan releaseKey IS NULL, urut collectDate, lineId
  untuk tiap hari:
    plannedQtyPcs = releasedQty (backlog tidak dirilis)
    hari OVERLOAD tanpa approvedOverload → blocked-overload
    qty 0 → tandai releaseKey, status no-release-needed
    selain itu → buat QueueItem per kanban unit
      releaseKey hari = `${releaseBatch}:${day.id}`
```

Keputusan teknis:

- **`releaseKey` per hari.** Index `releaseKey` unik global. Satu key per request
  akan bentrok pada plan multi-hari, jadi nilai tersimpan adalah
  `${batch}:${day.id}`. Uniqueness tetap dijamin database.
- **Row lock.** Tanpa lock, dua request bersamaan sama-sama membaca
  `releaseKey = null` dan menggandakan QueueItem. Lock parent plan membuat satu
  request menunggu sampai transaksi pertama commit.
- **Idempotency.** Request ulang dengan key sama mengembalikan detail dari
  database dan `createdQueueItems = 0`. Retry aman.
- **Key berbeda.** Setelah rilis pertama, key kedua ditolak 409 agar tidak ada
  dua sumber kebenaran untuk plan yang sama. Rekonsiliasi A-09 diperlukan bila
  memang harus merilis ulang.
- **Field QueueItem dari Master Data.** `type`, `process`, `packaging`,
  `cycleTime` berasal dari `ProductionPart`. Sebelumnya dibaca dari
  `WeeklyProductionPlanLine` yang tidak punya kolom itu.
- **`model` dari line.** `WeeklyProductionPlanLine.model` dipakai apa adanya,
  bukan `type`.

Aturan bisnis yang dipertahankan:

- Release quantity = `plannedQtyPcs`.
- Backlog tetap tersimpan, tidak masuk QueueItem.
- Satu QueueItem per kanban unit (`ceil(qty / packaging)`).
- Release tidak menulis `StockItem`, `StoreIn`, `StoreOut`, atau `LedgerEntry`.

## 4. Perubahan kontrak

Request release:

```json
{
  "releaseReason": "min 5 karakter",
  "releaseKey": "opsional, stabil untuk retry",
  "queuePrefix": "alias lama, tetap diterima"
}
```

Respons sukses tetap `{ ok, releasedDays, createdQueueItems, releaseBatch, details }`.
Status baru: **409** saat plan sudah dirilis dengan key berbeda.

Frontend: `WeeklyPlanReleaseInput` sekarang punya `releaseKey?`; `queuePrefix?`
dipertahankan sebagai alias. UI tetap mengirim `releaseReason` saja karena gate
belum dibuka.

## 5. Perubahan test

- Fixture bagian shift memakai baris DB yang sudah ada (`Shift 1`, `Shift 2`),
  bukan membuat baris `S1`/`S2`, agar tidak memicu `SHIFT_CONFIG_AMBIGUOUS`.
- Fixture overload baru: part `${PREFIX}OVH`, cycle time `300 s`, qty `1200`.
- Assertion `approvedOverload` mengikuti bentuk respons route (`data.plan`).
- Kasus reason < 10 karakter diuji sebagai **422** karena Zod berjalan sebelum
  service.
- Hitungan QueueItem memakai delta (sebelum vs sesudah) agar tidak terpengaruh
  item dari test sebelumnya.
- Cleanup memakai `planId`/`planNumber` yang dicatat saat run; tidak bergantung
  pada format nomor rencana.

## 6. Batasan yang tersisa

- `tests/db/verifyCycleTimes.test.ts` masih memakai `prisma.partMaster` yang
  tidak ada di schema (`ProductionPart`). Test itu committed dan tidak diubah;
  kegagalannya pre-existing.
- Penomoran `no` QueueItem kini memakai sequence `QueueItem_no_seq` lewat
  `allocateQueueNo` (lihat
  [STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md](./STAGE4-QUEUE-NUMBERING-HARDENING-REPORT.md)).
  Nomor tidak dipakai ulang setelah delete dan aman untuk scan/release paralel.
  Catatan: `no` tetap nomor urut tampilan; reorder/archive memadatkannya.
- `releaseKey` default `REL-${Date.now()}` tidak stabil. Klien yang butuh retry
  harus mengirim `releaseKey` sendiri.

## 7. Verifikasi

Lihat [STAGE4-APPROVAL-RELEASE-VERIFICATION.md](./STAGE4-APPROVAL-RELEASE-VERIFICATION.md).
Ringkas: HTTP 21/21, persist HTTP 10/10, persist unit 5/5, backend unit 280/280,
frontend 268/268, typecheck backend/frontend lulus, build frontend lulus.
Dua kegagalan full DB suite berasal dari test lama `verifyCycleTimes.test.ts`.
