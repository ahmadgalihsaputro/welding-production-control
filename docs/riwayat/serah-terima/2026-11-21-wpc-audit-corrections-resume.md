# Handoff — Koreksi Audit WPC

## Pemicu

User akan menulis tepat: `Lanjut`.

Artinya: lanjut eksekusi rencana implementasi dari Task 1. Jangan tanyakan ulang ruang lingkup, desain, atau metode. Anggap persetujuan sudah ada.

## State saat dijeda

- Desain disetujui user dengan `SETUJU`.
- Spec: `docs/superpowers/specs/2026-11-21-wpc-audit-corrections-design.md`
- Plan: `docs/superpowers/plans/2026-11-21-wpc-audit-corrections.md`
- Metode eksekusi: Native. User meminta cukup menulis `Lanjut` pada sesi baru maupun sesi ini.
- Belum ada perubahan kode produksi. Yang baru dibuat hanya spec, plan, dan handoff ini.
- Branch `wpc-p1-p3-audit-fixes`. Tidak push, tidak merge.

## Aturan saat lanjut

- Pakai skill `executing-plans`, lalu `verification-before-completion`, lalu `requesting-code-review` untuk review akhir.
- TDD: tulis test, lihat gagal, implementasi minimal, lalu suite penuh.
- Uji database hanya di schema `wpc_audit`. Jangan menulis ke `public`.
- UI mengikuti pola `hasRole` yang dipakai menu lain. Jangan buat komponen baru.
- Hardware tetap `BLOCKED`. Jangan klaim pengujian fisik.
- `NODE_ENV` dan password DB bukan perbaikan kode.

## Task berikutnya

Task 1 dari plan: pindahkan mutasi stok supplier dari scan ke penutupan antreian admin.

1. Test gagal untuk `stockMovementForRequest` di `backend/tests/materialScan.test.ts`.
2. Implementasi helper di `backend/src/lib/materialScan.ts`.
3. Ubah `backend/src/lib/scan.ts` dan `backend/src/routes/material.ts`.
4. Ubah `frontend/src/data/materialStockCopy.ts`, `SupplierQueuePage.tsx`, dan testnya.
5. Update R8 dan progress.md.
6. Verifikasi backend + frontend penuh dan integration `wpc_audit`.
7. Commit Task 1.

Setelah Task 1: Task 2 (guard jadwal), lalu Task 3 (rate limit + CORS), lalu review branch.

## Lingkungan

- Backend: `http://127.0.0.1:4001/api`, UI `http://127.0.0.1:5174`, DB schema `wpc_audit`.
- Server mungkin masih aktif dari sesi sebelumnya. Cek health sebelum uji.
- Edge: `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`.
- `public` baseline: `MaterialRequest=7`, `QueueItem=15`, `CompletedBox=0`.
