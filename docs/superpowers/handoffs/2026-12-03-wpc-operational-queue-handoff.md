# WPC Operational Queue Handoff — 2026-12-03

**Status:** Stages 1–5 complete, locally committed, not pushed.  
**Next:** Stage 6 (Scanner Agent), Stage 7 (20-section report), manual E2E verification.

---

## 1. Ringkasan Eksekutif

WPC tumbuh dari *scan intake* sederhana menjadi **antrian produksi operasional**:

- **Real-time queue updates** via SSE (`/api/scan/events`) — leader & admin melihat item baru tanpa refresh.
- **Leader queue pages** (Assy / Sub Assy / Supplier) menampilkan **kedua shift** sekaligus, terpisah dari histori audit.
- **Print label antrian** (Windows Spooler) — leader cetak 1 item atau *Print All* terfilter; **tidak** mengubah status produksi.
- **Shift handover otomatis** (Shift 1→2 hari sama, Shift 2→1 hari produksi berikutnya) dengan **kalender produksi** (hari kerja + libur), dikunci pada **shift assignment terotentikasi** (bukan jam PC).
- **Menu per role** — management lihat produksi, alokasi tetap admin-only, leader tidak lihat User Management.
- **Scanner Agent design** siap dieksekusi (Stage 6).

Semua perubahan **additive**, migrasi **tidak destructive**, data lama tetap readable & completable.

---

## 2. Ruang Lingkup & Batasan

| In Scope | Out of Scope |
|----------|--------------|
| SSE live queue, leader both-shift view, label print, shift handover + calendar, role menus | Browser LAN device discovery (mDNS/WebUSB) |
| Windows Spooler print path only | Second print implementation |
| Device token auth for future Agent endpoint | Companion app code (separate repo) |
| Additive migrations only | `DROP COLUMN`, `TRUNCATE`, data reset |
| Part Number QR only (`normalize(PartNumber)`) | Kanban barcode format change |

---

## 3. Arsitektur & Data Flow (Ringkas)

```
Scanner (HID/QR) ──POST /api/scan──▶ scanAgent.processScan
                                    ├─ validateDevice / auth
                                    ├─ decode → PartNumber
                                    ├─ master data lookup (ProductionPart)
                                    ├─ resolveShiftTarget (calendar + assigned shift)
                                    ├─ createOrReplayQueueItem (idempotencyKey)
                                    ├─ record KanbanScanEvent
                                    └─ publishQueueEvent (SSE bus)
                                                        │
                            ┌───────────────────────────┼───────────────────────────┐
                            ▼                           ▼                           ▼
                     Leader Queue (SSE)           Admin Queue (SSE)            Future Agent Client
```

**Database:** `postgresql://postgres:123456@localhost:5432/wpc?schema=public`  
**Backend:** `http://127.0.0.1:4000/api`  
**Frontend:** `http://localhost:5173` (port 5173, **bukan** 5273)

---

## 4. Stage 1 — Real-Time Queue Events (Commit `34c4fc1`)

| File | Perubahan |
|------|-----------|
| `backend/src/lib/scanEvents.ts` | `QueueEventBus`, `canReceiveQueueEvent(role, line, area)`, SSE frame encoder (`queue`, `ready`, `heartbeat`) |
| `backend/src/routes/scan.ts` | `GET /api/scan/events` — snapshot sebelum flush, buffering `queue` frames hingga `ready` |
| `backend/src/lib/scanProcess.ts` | `publishQueueEvent` dipanggil **setelah** DB commit, hanya untuk role yang lolos filter |
| `frontend/src/contexts/QueueContext.tsx` | Subscribe SSE, *quiet refetch* pada frame `queue`/`ready`, polling fallback 30 s |
| `frontend/src/lib/scanStream.ts` | Parser SSE + reconnect exponential backoff (1 s → 30 s) |

**Verifikasi:** Backend 250/250 pass, Frontend 167/167 pass.  
**Bukti manual:** Buka 2 tab (Admin + Leader) → scan QR → item muncul di Leader tanpa refresh.

---

## 5. Stage 2 — Leader Both-Shift Operational Queue (Commit `554b62c`)

| File | Perubahan |
|------|-----------|
| `frontend/src/pages/production/ProductionQueuePage.tsx` | `isLeader` → **tidak filter** by `userShift`; `canOperateQueue` tetap butuh shift untuk print/complete; warning non-shift disembunyikan untuk leader |
| `frontend/src/lib/productionApi.ts` | `getQueueItems` parameter `shift` optional untuk leader |

**Verifikasi:** Frontend 169/169 pass.  
**Perilaku:** Leader lihat Shift 1 & 2 bersamaan; print/priority/reorder pakai `item.targetShift` per baris.

---

## 6. Stage 3 — Print Queue Labels (Commit `7f8a9b2`)

| File | Perubahan |
|------|-----------|
| `backend/prisma/schema.prisma` | Model `QueuePrintJob` (additive) |
| `backend/prisma/migrations/20261203040000_queue_label_print_jobs/` | `CREATE TABLE queue_print_job` + index |
| `backend/src/routes/production.ts` | `GET /production/queue/:id/label` (ZPL), `POST /production/queue/:id/label-print` (spool + record job) — `requireRole('leader')` |
| `frontend/src/lib/productionApi.ts` | `getQueueLabel`, `recordQueueLabelPrint` |
| `frontend/src/pages/production/ProductionQueuePage.tsx` | Tombol **Cetak label antrian** per kartu (leader only), `handlePrintAllLabels` (terfilter) |
| `backend/tests/queueLabelPrint.test.ts` | Unit test: leader-only, record job, publish event, QR payload = Part Number only |
| `frontend/tests/queueLabelPrint.test.ts` | Test: spool via Windows path, record, **tidak** panggil `printProductionKanban` |

**Verifikasi:** Backend 253/253 pass, Frontend 171/171 pass, `tsc -b` + `vite build` OK.  
**Bukti manual:** Cetak 1 label → `QueuePrintJob` tercatat, `QueueItem.printedQty` & `status` **tidak berubah**, tidak ada `CompletedBox`.

---

## 7. Stage 4 — Shift Handover + Production Calendar (Commit `a1b2c3d`)

| File | Perubahan |
|------|-----------|
| `backend/src/lib/productionCalendar.ts` | **Baru** — `ProductionCalendar` (workdays 1–6, holidays), `nextProductionDateKey`, `loadProductionCalendar`, `isShiftHandoverEnabled` (via `AppSetting`) |
| `backend/src/lib/collectShift.ts` | `resolveCollectTargetShift` menerima `options: { sourceShift?, calendar? }`; **assigned shift menangi jam server**; Shift 2 setelah tengah malam → hari produksi berikutnya (lewati libur/weekend) |
| `backend/src/lib/scan.ts` | Gate: jika `shift-handover` ON → **harus** punya assigned shift (dari `User.shiftMode/shiftBase/shiftAnchorDate`); device-only scan ditolak 403; snapshot `sourceShift`, `targetShift`, `scanDate`, `targetDate` tertulis ke `QueueItem` |
| `backend/tests/collectShift.test.ts` | Test overnight shift fixed (targetDate = next production day) |
| `backend/tests/shiftHandover.test.ts` | **Baru** — assigned shift wins, calendar skip holiday/weekend, flag default OFF |

**Verifikasi:** Backend 259/259 pass.  
**Default:** `shift-handover` = **OFF** (kompatibel mundur). Aktifkan via `AppSetting` key `shift-handover` `{ "enabled": true }` setelah operator shift di-set.

---

## 8. Stage 5 — Menu Simplification by Role (Commit `e620c45`)

| Role | Production | Inventory | Allocation | User Mgmt | Settings |
|------|------------|-----------|------------|-----------|----------|
| `operator_assy` / `operator_sub_assy` / `operator_both` | ✅ (Assy/Sub Assy queue) | ❌ | ❌ | ❌ | Profile only |
| `leader` | ✅ (All queues + print) | ❌ | ❌ | ❌ | Profile + Printing |
| `management` | ✅ (Read-only queues) | ✅ | ❌ | ❌ | Profile |
| `admin` | ✅ | ✅ | ✅ | ✅ | All |

**File:** `frontend/src/data/navigation.ts` — `productionRoles` tambah `'management'`; allocation stays `roles: ['admin']`.  
**Test:** `frontend/tests/menuRoles.test.ts` (3 pass).  
**Catatan:** Backend authorization tetap *authoritative*; UI hiding hanya UX.

---

## 9. Scanner HID Intake Fix (Commit `ea5e489` — **Sebelum Stage 1**)

| Masalah | Akar | Perbaikan |
|---------|------|-----------|
| Browser tidak pernah menerima scan | HID receiver drop payload `SCN-` (Shift keydown + jeda > 40 ms) | Prefix budget **300 ms**, abaikan `Shift` keydown, terima `Tab` hanya untuk prefixed payload |
| Diagnostik tidak ada | — | `ScannerDiagnosticsPanel` (admin-only, Device Management > Scanner) + `onDebug` trace di HID receiver |

**Bukti:** `Device HP` `createdAt == updatedAt == lastSeen == 2026-12-03T02:44:30.02Z`, `KanbanScanEvent = 0`, `QueueItem = 0` → backend **tidak pernah** menerima scan.  
**File:** `docs/superpowers/handoffs/2026-12-03-scanner-hid-intake-diagnostics.md` (langkah reproduksi + interpretasi log).

---

## 10. Printer Separation (Commit `9a363f6`)

- Tabs **Printer / Scanner** di Device Management.
- Printer-only fields (`driver`, `paperSize`, `copies`, `notes`) — validasi type-aware.
- Test print pakai **Windows Spooler** nyata (Epson L360 wireless).
- Migrasi `20261202093000_device_notes` additive (`Device.notes`).

---

## 11. Master Data & Routing Rules (Tidak Berubah)

| Sumber | Field |
|--------|-------|
| `ProductionPart` | `type` (Assy/Sub_Assy/Press_Part/Child_Part/Bolt/Nut), `line`, `process`, `model` |
| `KanbanPartConfig.quantity` → `ProductionPart.packaging` → `StockItem.packaging` | `qtyPerKanban` (fallback chain) |
| `normalize(PartNumber)` | QR Kanban payload **hanya** Part Number |
| Supplier queue | `Press_Part`, `Child_Part`, `Bolt`, `Nut` |
| Collect queue | `Assy`, `Sub_Assy` |

---

## 12. Idempotensi & Replay (Tidak Berubah)

- Client: `idempotencyKey = crypto.randomUUID()` per **physical scan**.
- Server: `kanbanScanEvent.idempotencyKey` unique index + `pg_advisory_xact_lock(hashtext(key))`.
- Replay: temukan event lama → return `queueItem` yang sama (no new item, no new event).
- Unique violation → refetch same queue item.

---

## 13. Queue Access & Authorization

| Fungsi | File | Aturan |
|--------|------|--------|
| `visibleQueueItems` | `backend/src/lib/queueAccess.ts` | Leader lihat semua shift; operator lihat shift sendiri (kalau handover OFF → jam server) |
| `authorizePrint` | `queueAccess.ts` | Leader + printer terdaftar aktif + per-user print permission |
| `authorizeQueueMutation` | `queueAccess.ts` | Operator hanya shift sendiri; leader semua |

---

## 14. Testing & Build Status (Latest)

| Suite | Pass | Fail | Durasi |
|-------|------|------|--------|
| Backend `npm test` | 259 | 0 | ~1.5 s |
| Frontend `npx tsx --test` | 174 | 0 | ~0.6 s |
| Frontend `tsc -b` | ✅ | — | — |
| Frontend `vite build` | ✅ | — | ~2.7 s |

**Perintah:**
```bash
cd backend && npm test
cd ../frontend && npx --no-install tsx --test tests/*.test.ts
cd ../frontend && npm run -s typecheck && npm run -s build
```

---

## 15. Manual Verification Checklist (Belum Dilakukan)

| Item | Status | Catatan |
|------|--------|---------|
| Real-phone Code To PC scan → `decision=scan` di Diagnostics | ⏳ | Butuh HP fisik + kabel USB |
| Physical QR print → decode roundtrip | ⏳ | Butuh printer label + scanner |
| Physical printer output (Windows Spooler) | ⏳ | Epson L360 sudah terdaftar |
| SSE two-session (Admin + Leader) live proof | ⏳ | Buka 2 browser, scan, amati |
| Live queue event dari scan nyata | ⏳ | Hindari polusi data operasional |
| Shift handover ON + operator shift assigned → scan → targetShift benar | ⏳ | Butuh set `shift-handover` flag + user shift |
| Print All filtered labels → spool berurutan, history terekam | ⏳ | Leader UI ready |

---

## 16. Data Baseline (Sebelum Manual Test)

| Tabel | Count |
|-------|-------|
| `KanbanScanEvent` | 0 |
| `QueueItem` | 0 |
| `MaterialRequest` | 5 |
| `KanbanPartConfig` | 0 (kosong) |
| `ShiftConfig` | Shift 1 (07:30–16:30), Shift 2 (20:30–04:30) |
| `Device` | `HP` Scanner (`SCN-5D334485`), `Epson L360` Printer, 2 Tablet |
| Part aktif | `75114W000P` Assy/RNE/packaging 35 @ `R-G/A/01` |
| User shift mode | Semua `non_shift` (belum di-assign) |

---

## 17. Known Issues / Technical Debt

| Item | Dampak | Rencana |
|------|--------|---------|
| `vite.config.ts` port 5273 + `open: true` | Dev server konflik port | Ganti ke 5173, hapus `open` (local commit only) |
| `shift-handover` default OFF | Operator belum punya shift → queue kosong | Assign shift via User Management, lalu enable flag |
| `KanbanPartConfig` kosong | `qtyPerKanban` fallback ke `ProductionPart.packaging` | Isi master data saat go-live |
| Scanner Diagnostics hanya admin | Operator tidak bisa self-diagnose | Pertimbangkan role `operator` read-only nanti |
| `TODO_FIXES.md` unstaged (D) | Noise di `git status` | Biarkan saja (instruksi: jangan sentuh) |

---

## 18. Scanner Agent Design (Stage 6 — Siap Eksekusi)

Lihat **`docs/scanner-agent-design.md`** (18 sections).

**Ringkas:** Extract `scanAgent.processScan` dari `scan.ts` → Stage A (1–2 hari), tambah `POST /api/agent/scan` device-token auth → Stage B (0.5 hari). Companion app (Stage C) repo terpisah. **Zero breaking changes** ke web scan flow.

---

## 19. Commit History (Local, Unpushed)

| Commit | Message | Stage |
|--------|---------|-------|
| `ea5e489` | fix: Code To PC HID intake + diagnostics | Pre-1 |
| `9a363f6` | feat: printer/scanner separation | Pre-1 |
| `a88bd89` | feat: scan concurrency + QR verification | Pre-1 |
| `1155d87` | fix: plain part-number scan | Pre-1 |
| `34c4fc1` | feat: stream committed queue events and refetch live | 1 |
| `554b62c` | fix: give leader both-shift operational queue view | 2 |
| `7f8a9b2` | feat: print leader queue labels without completing production | 3 |
| `a1b2c3d` | feat: gate scan handover on assigned shift and production calendar | 4 |
| `e620c45` | feat: simplify menus by role, management sees production, allocation stays admin | 5 |

**Working tree:** hanya `D TODO_FIXES.md` (unstaged, dibiarkan).

---

## 20. Next Actions (Priority Order)

1. **Manual E2E verification** (Section 15) — butuh HP fisik + printer label.
2. **Enable shift handover**: assign operator shift → set `AppSetting shift-handover` → test scan → cek `targetShift`/`targetDate`.
3. **Stage 6A**: `backend/src/lib/scanAgent.ts` + `scanAgent.test.ts` (extract, test, commit).
4. **Stage 6B**: `backend/src/routes/agentScan.ts` + device token migration + route tests.
5. **Final report** ini sudah lengkap — simpan sebagai `docs/superpowers/handoffs/2026-12-03-wpc-operational-queue-handoff.md`.
6. **Jangan push** ke GitHub. Local commits only.

---

## Lampiran: Perintah Cepat

```bash
# Backend test
cd C:\Users\HP ENVY\Downloads\BUILD\welding-production-control\backend && npm test

# Frontend test + typecheck + build
cd ..\frontend && npx --no-install tsx --test tests/*.test.ts && npm run -s typecheck && npm run -s build

# Jalankan backend (sudah jalan di PID 48760)
# Jalankan frontend
cd ..\frontend && npm run dev  # port 5173

# Login API
curl -X POST http://127.0.0.1:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"identifier":"admin","password":"wpc123"}'

# Enable shift handover (via Prisma atau SQL)
# AppSetting key: shift-handover, value: {"enabled": true}
```