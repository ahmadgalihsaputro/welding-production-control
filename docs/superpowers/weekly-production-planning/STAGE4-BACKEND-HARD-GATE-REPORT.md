# Stage 4 — Backend Hard Gate dan Koreksi Konfigurasi

Status: **NO-GO operasional**. Gate UI dan backend tetap tertutup. Tidak ada perubahan database produksi, Master Data, ShiftConfig, AppSetting, `.env`, `DATABASE_URL`, atau migration.

## Activation dan readiness

`backend/src/middleware/stage4Operations.ts` melindungi endpoint `/api/weekly-plan/:id/calculate` saat `persist=1` atau `persistOverwrite=1` (alias `true` juga berlaku), `/:id/approve`, dan `/:id/release`. Urutan: autentikasi, RBAC Admin, gate, lalu handler. Default deny; hanya nilai server `STAGE4_OPERATIONS_ENABLED=true` lolos pemeriksaan aktivasi. Respons tertutup: HTTP `423`, `code: STAGE4_OPERATIONS_DISABLED`. Non-Admin tetap `403`. Retry/replay masuk dari jalur yang sama dan diblokir sebelum transaksi serta lookup release key. Preview Admin tanpa persist tetap mendapat hasil dan `readinessBlockers`.

Flag aktif saja tidak cukup. Kebijakan yang sama menolak operasi dengan HTTP `409` / `STAGE4_NOT_READY` selama A-02, A-06, A-08, atau cycle time provisional masih menjadi blocker. Blocker tersebut tercatat dalam kode; penghapusannya memerlukan keputusan dan perubahan yang ditinjau terpisah. Persist/approval juga memeriksa alokasi, kalender, shift, dan master data; HTTP release memeriksa konfigurasi terkini serta cycle time dan tanggal produksi sebelum replay atau insert antrean. Lock release dan penyimpanan `releaseKey` tidak diubah. `operationalReady` tetap `false`, termasuk bila semua cycle time tersedia atau rencana belum punya alokasi.

Buffer empat jam dan efisiensi 85% tidak diterapkan. Hubungan `productionDate` dan `collectDate` tetap sesuai A-06 yang belum diputuskan. Lima cycle time provisional tetap `57`, `62`, `68`, `74`, `81` detik/pcs sesuai audit sebelumnya.

## Shift dan kalender

- Shift aktif dengan jam/operator tidak positif atau overtime invalid menghasilkan `SHIFT_CONFIG_INCOMPLETE` dan kapasitas nol untuk shift itu. Kapasitas shift valid tetap `round(workHours × 60 × operatorCount)` dan `round(maxOvertimeMinutes × operatorCount)`. Overtime S1 9 menit tetap 9 dan memicu `SHIFT_CONFIG_MISMATCH` terhadap standar 200. Jika tidak ada shift berkapasitas valid, preview tidak mengalokasikan produksi; demand yang sudah dapat dikonversi ke unit tetap backlog.
- Collect, alokasi produksi, dan load leveling memakai `isWorkingDate`: **override > holiday > workday > non-working**. Cuti bersama tidak mengubah hari kerja tanpa konfirmasi terpisah. Override dapat membuka akhir pekan ataupun tanggal libur. Leveling hanya memindahkan unit antartanggal kerja rencana bila deadline mengizinkan. Demand pada tanggal lama yang sekarang non-working menjadi backlog pada tanggal itu; engine tidak mengarang tanggal pengganti. Tanggal kalender tetap date-only dan suite dijalankan dalam `Asia/Jakarta`.
- Kalender yang hilang, parsial, atau invalid tidak dianggap resmi. Fallback yang ada hanya untuk preview; belum ada perubahan `production-calendar` produksi. Aturan hari kerja yang sama berlaku bagi pembaca ProductionCalendar yang sudah ada.

## Bukti regresi

| Pemeriksaan | Hasil |
|---|---|
| Backend unit `TZ=Asia/Jakarta` | 296/296 lulus |
| HTTP real router + autentikasi JWT, Prisma diganti fixture in-memory | Persist, overwrite, kombinasi keduanya, approve, dan release: `423`, tanpa transaksi; retry key sama `423`; preview `200` dengan readiness false; Leader `403` |
| Shift dan kalender | Kapasitas nol tanpa fallback, rumus konfigurasi valid, S1 mismatch, override vs holiday, holiday vs workday, cuti bersama, leveling, non-working, dan konservasi alokasi/backlog lulus |
| Typecheck dan build backend | Lulus |
| Frontend test, typecheck, dan build | 268/268; typecheck dan build lulus. Warning bundling dynamic import sudah ada |
| Full DB stage 4 dan antrean | Tidak dijalankan: `WPC_TEST_DB` dan `WPC_TEST_DATABASE_URL` tidak tersedia; berhenti sebelum koneksi |

Suite HTTP DB lama tetap memuat skenario persist, release, backlog, dan concurrency. Setelah preflight, kedua suite positif memakai simulasi persetujuan bisnis **khusus proses test**; tidak mengatur activation flag. Suite gate HTTP in-memory memakai middleware produksi tanpa simulasi. Invarian basis data, locking, dan hasil replay sukses belum diverifikasi ulang pada ronde ini.

## File

- Gate/API: `backend/src/middleware/stage4Operations.ts`, `backend/src/routes/weeklyPlan.ts`.
- Shift dan alokasi: `backend/src/services/productionPlanning.service.ts`, `backend/src/lib/productionPlanningCore.ts`.
- Kalender: `backend/src/lib/productionCalendar.ts`, `backend/src/lib/weeklyPlan.ts`, `backend/src/lib/kanbanAllocation.ts`.
- Test: `backend/tests/unit/{stage4HardGate,stage4Calendar,weeklyPlan,kanbanAllocation}.test.ts`, `backend/tests/helpers/testServer.ts`, `backend/tests/db/{stage4PersistHttp,stage4ApprovalReleaseHttp}.test.ts`.
- Dokumentasi: laporan ini, `PROGRESS.md`, `NEXT-STEP.md`, `STAGE4-APPROVAL-RELEASE-VERIFICATION.md`, dan `STAGE4-CONFIGURATION-INTEGRATION-REPORT.md`.
