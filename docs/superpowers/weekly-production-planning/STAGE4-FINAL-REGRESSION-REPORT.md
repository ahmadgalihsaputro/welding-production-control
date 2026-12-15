# Stage 4 — Laporan Regresi Akhir (Fase 7, UI Integrasi)

Tanggal: 2026-12-15
Lingkup: regresi akhir Fase 1–7 integrasi UI Weekly Production Plan.
Sifat: laporan baca-saja atas hasil uji; tanpa commit dan tanpa push.
Status Stage 4 tetap **NO-GO operasional** (lihat bagian Verdict).

## 1. Ringkasan eksekusi

| Area | Hasil |
|---|---|
| Frontend unit test | 252/252 lulus |
| Backend unit test | 280/280 lulus |
| Frontend typecheck | lulus |
| Backend typecheck | lulus |
| Frontend build | lulus |
| Browser QA (mock API) | 181/181 check lulus, 0 console error |
| DB test | tidak dijalankan (env test DB tidak diset; preflight menolak) |
| Database produksi `wpc` | tidak disentuh |
| Backend/algoritma/schema/migration/`.env` | tidak diubah |

QA dijalankan dengan konfigurasi yang sudah ada: mock API port 4400, Vite port
5174, Edge headless CDP port 9333.

## 2. Hasil QA browser per fase

| Driver | Check | Hasil | Catatan |
|---|---|---|---|
| `qaDriver.mjs` (Fase 1–2) | 46 | 46/46 | Driver diperbarui: 6 tab, teks tab nyata, spinner deterministik |
| `qaDriverPhase3.mjs` | 35 | 35/35 | Loading state dicek sebelum screenshot |
| `qaDriverPhase4.mjs` | 31 | 31/31 | Loading state dicek sebelum screenshot |
| `qaDriverPhase5.mjs` | 27 | 27/27 | Menunggu badge "Alokasi tersimpan" |
| `qaDriverPhase6.mjs` (Fase 6–7) | 42 | 42/42 | Cakupan baru: pre-kalkulasi, nilai nyata, cancelled, non-Admin, gate jaringan |
| **Total** | **181** | **181/181** | 0 console error |

Cakupan baru Fase 6–7:

- Tab Persetujuan & Rilis dibuka sebelum kalkulasi: state "Belum dihitung", tanpa crash.
- Nilai statistik dari API: Total Demand 2.500, Terallokasi 1.950, Backlog 550,
  Overload 550 menit, Hari Overload 1, Total Backlog 550.
- Tombol Setujui Overload dan Rilis Produksi disabled dengan tooltip alasan.
- Rencana `cancelled` (fixture baru `plan-cancelled`): badge "Dibatalkan", tanpa
  tombol Hitung, tab aksi menampilkan state kosong.
- Login non-Admin (`qa.leader`): halaman "Akses dibatasi", tanpa tombol
  Hitung/Setujui/Rilis.
- Gate jaringan: tidak ada request `persist=1`, `persistOverwrite=1`, approval,
  atau release; semua request calculate adalah preview-only (POST tanpa flag).
- Regresi Fase 1–5 dijalankan ulang pada sesi yang sama.

`ERR_ABORTED Fetch` di file hasil QA berasal dari navigasi yang membatalkan
request yang sedang berjalan, bukan kegagalan API. Tidak ada console error.

## 3. Invarian dan aturan yang diverifikasi

| Aturan | Hasil | Bukti |
|---|---|---|
| `plannedQtyPcs = S1 + S2` | lulus | QA Fase 1–4, unit test core/regresi |
| `allocated + backlog = demand` | lulus | QA Fase 1–4, unit test |
| Backlog bukan spare capacity | lulus | fixture memisahkan backlog 550 pcs vs spare 2.320 menit; label tab terpisah |
| Tanggal produksi dan tanggal collect terpisah | lulus | QA Fase 1–4, label eksplisit |
| Preview bukan data tersimpan | lulus | callout preview + tab Data Tersimpan hanya membaca field persisted |
| Simpan/Timpa disabled | lulus | `STAGE4_PERSIST_ACTIVATED = false`, tombol disabled + tooltip |
| Approval/release disabled | lulus | tombol disabled + tooltip, tanpa endpoint |
| Tidak ada request persist/overwrite/approval/release | lulus | `Network.requestWillBeSent` di driver Fase 6–7 |
| Non-Admin tanpa aksi Admin | lulus | RoleGuard + browser test `qa.leader` |
| Rencana cancelled menampilkan status nyata | lulus | fixture `plan-cancelled`, badge "Dibatalkan" |
| Tidak ada nilai/status karangan | lulus setelah perbaikan | statistik tab Rilis kini dari `getReleaseInfo()` |

## 4. Defect yang ditemukan audit Fase 7 dan diperbaiki

1. **Statistik tab Rilis salah (bug nilai).**
   `Total Demand (pcs)` dihitung `totalBacklogMinutes + totalBacklogPcs` (campur
   satuan; tampil 1.100) dan `Terbalokasi (pcs)` memakai `totalBacklogPcs`
   (550), padahal alokasi nyata 1.950. Overload memakai backlog minutes.
   Perbaikan: `getReleaseInfo()` menjumlah baris alokasi dan join demand lewat
   `planDayDemand`; tab memakai nilai itu.
2. **Crash tab Persetujuan sebelum kalkulasi.**
   `getApprovalReleaseDisabledReasons(result || {} as ...)` membuat
   `hasOverload({})` mengakses `weeklySummary` yang tidak ada.
   Perbaikan: helper null-safe, halaman meneruskan `result` apa adanya, dan
   render memakai state "Belum dihitung".
3. **Sub-route Admin tanpa guard role.**
   `rolesForPath('/production/weekly-plan/:id')` tidak menemukan leaf menu dan
   jatuh ke `ALL_ROLES`, sehingga role non-Admin bisa membuka URL detail/edit.
   Perbaikan: `access.ts` mewarisi role menu induk untuk sub-route.
4. **Typo UI.** "Terbalokasi" menjadi "Terallokasi"; "Stage 4 belum siapa
   operasional" menjadi "belum siap operasional".

## 5. File yang berubah (belum di-commit)

Frontend:

- `frontend/src/pages/production/WeeklyPlanDetailPage.tsx` — statistik tab
  Rilis dari `getReleaseInfo`, null-safe approval, typo.
- `frontend/src/lib/approvalReleaseView.ts` — join demand via `planDayDemand`,
  null-safe `hasOverload`/`isOperationallyReady`.
- `frontend/src/config/access.ts` — role sub-route mewarisi menu induk.
- `frontend/tests/weeklyPlanStage4Phase6.test.ts` — nilai nyata, edge case
  demand tanpa collect date, guard role.

QA (artefak, bukan aplikasi):

- `docs/qa/stage4-phase1-2/mockApi.mjs` — delay kalkulasi deterministik,
  fixture `plan-cancelled`, login `qa.leader`.
- `docs/qa/stage4-phase1-2/qaDriver.mjs`, `qaDriverPhase3.mjs`,
  `qaDriverPhase4.mjs`, `qaDriverPhase5.mjs`, `qaDriverPhase6.mjs`.
- `docs/qa/stage4-phase1-2/screenshots/*` — screenshot dan `qa-result*.json`
  hasil eksekusi ulang.
- `docs/qa/stage4-phase1-2/README.md` — fixture, skenario Fase 6–7, temuan.
- `.gitignore` — tambah `docs/qa/**/edge-profile/`.

Dokumen:

- `docs/superpowers/weekly-production-planning/PROGRESS.md`
- `docs/superpowers/weekly-production-planning/NEXT-STEP.md`
- `docs/superpowers/weekly-production-planning/STAGE4-PRODUCTION-UI-INTEGRATION-PLAN.md`
- `docs/superpowers/weekly-production-planning/STAGE4-FINAL-REGRESSION-REPORT.md` (dokumen ini)

Tidak berubah: backend, algoritma Stage 4, schema, migration, `.env`,
keputusan bisnis A-02/A-06/A-08, Master Data, kalender, dan data produksi.
Commit `e0d78c9` tidak diubah.

## 6. Activation gate

- `STAGE4_PERSIST_ACTIVATED = false` di `WeeklyPlanDetailPage.tsx`.
- `handlePersist` berhenti lebih awal saat gate false.
- Tombol Simpan/Timpa, Setujui Overload, dan Rilis Produksi disabled dengan
  tooltip.
- Endpoint approval/release belum ada di backend.
- Migration Stage 4 belum diterapkan ke `wpc`.
- QA membuktikan tidak ada request persist/overwrite/approval/release dari UI.

## 7. Audit database

- QA browser memakai API mock; tidak ada koneksi database.
- Backend dev port 4000 tidak dijalankan.
- Preflight DB test dijalankan: `WPC_TEST_DB=(tidak diset)`,
  `WPC_TEST_DATABASE_URL` tidak diset, guard menolak. Karena itu suite DB tidak
  dijalankan dan tidak ada reset/seed/truncate/drop.
- Tidak ada operasi tulis ke `wpc` selama sesi ini.

## 8. Risiko dan batasan yang tersisa

1. Kalkulasi tetap memakai `productionDate = collectDate` (A-06 belum diputuskan).
2. Cycle time belum memasukkan efisiensi 85% (A-08 belum diputuskan); 5 part
   Assy masih `NULL`.
3. Buffer 4 jam dan pengurangan stok belum diterapkan (A-02 belum diputuskan).
4. Shift dan kalender masih hard-code; `ProductionCalendar` belum ada.
5. Approval overload dan release produksi belum punya endpoint/kolom.
6. Verifikasi UI memakai mock, bukan backend asli; kontrak mengikuti
   `backend/src/routes/weeklyPlan.ts`.
7. `qa-result*.json` memuat `ERR_ABORTED` dari navigasi; bukan kegagalan API,
   tetapi metrik ini tidak bisa dipakai sebagai bukti nol kegagalan jaringan.
8. Perubahan Fase 6–7 masih belum di-commit; commit `e0d78c9` hanya mencakup
   Fase 3–5.

## 9. Verdict terpisah

| Area | Verdict | Alasan |
|---|---|---|
| UI Stage 4 (Fase 1–7) | **Siap untuk review pengguna** | 181/181 QA, 252/252 unit, invarian tampil benar, gate nonaktif, akses role diperbaiki |
| Backend kalkulasi & persistence | **Tidak berubah, belum GO** | Unit 280/280 lulus, tetapi aturan bisnis A-02/A-06/A-08 belum final dan migration produksi belum diterapkan |
| Master Data & konfigurasi | **Belum siap** | 5 part cycle time `NULL`, ShiftConfig/ProductionCalendar belum resmi |
| Business | **NO-GO** | Keputusan A-02/A-06/A-08 dan MD/CFG masih terbuka |
| Operasional produksi | **NO-GO** | Persistence, approval, release, dan migration produksi belum diaktifkan |

Kesimpulan: UI Stage 4 selesai dan terverifikasi sebagai lapisan tampilan,
tetapi Stage 4 **belum layak produksi**. Kelulusan test tidak mengubah status
NO-GO operasional.

## 10. Langkah yang tidak dilakukan

- Tidak commit dan tidak push.
- Tidak mengubah algoritma, backend, schema, migration, `.env`, Master Data,
  kalender, atau data produksi.
- Tidak menjalankan suite DB.
- Tidak mengaktifkan persist, overwrite, approval, atau release.
- Tidak menghapus artefak QA.
