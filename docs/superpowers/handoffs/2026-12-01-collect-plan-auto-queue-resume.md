# Handoff — Collect Plan + Auto Queue (2026-12-01 08.30)

## Status per 2026-11-30 17.33 WIB

Workspace: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`
Branch: `main`, HEAD `c1e6e6e`, ahead of origin, **tidak di-push**.
Sesi OpenCode: `ses_e038976fdffevPGP4x7kIJVhLb`.
Database: `postgresql://postgres:123456@localhost:5432/wpc?schema=public`. Port normal `4000`/`5173`.

Selesai dan review clean:

| Task | Commit | Catatan |
|---|---|---|
| T1 schema/migrasi | `e7cb8d9` | `CollectPlan`, `KanbanScanEvent`, field trace |
| T2 qty resolver | `bc29f86`, `fc4e027` | `backend/src/lib/kanbanMaster.ts` |
| T3 QR wajib `kanbanId` | `6d3f047`, `d271d1a` | kartu lama 422 reprint, preview key ditolak |
| T4 shift target | `cf20ba0`, `0957c42` | `backend/src/lib/collectShift.ts` |
| T5 scan Assy → `QueueItem` | `ddf081e`, `e0738c2` | langsung, dedup `kanbanId`, over/unplanned, SSE after commit, snapshot diperbaiki |
| T6 CollectPlan API | `c1e6e6e`, `ddec401` | CRUD/list, 409 conflict, snapshot qty, summary |
| T7 CollectPlan admin UI | `e4a6990`, `61eecc0` | targeted 7/7, typecheck/build green, review+fix-round clean |

T6 review + fix round clean. Commit fix `ddec401` (snapshot qty dihitung ulang saat `partNumber` berubah). Reviewer awal `ses_dd3fc1059ffebLTRgn3TlIIwS0`, re-review `ses_dd3f726c9ffe1EvnAy2dh8mfmt`. Parked: counter scan tetap melekat pada part lama jika plan aktif di-repoint; hindari repoint plan yang sudah punya scan.
Ledger: `.superpowers/sdd/2026-11-30-collect-plan-auto-queue/progress.md`.
Laporan per task: `.superpowers/sdd/2026-11-30-collect-plan-auto-queue/task-*-report.md`.

## Task berikutnya

1. Verdict review T6. Jika ada finding, resume implementer `ses_dd4003b2fffedrM42qgYqZOLah` untuk fix round, lalu re-review.
2. T7 — UI admin CollectPlan di-commit `e4a6990`. Review `ses_dd3f16fe1ffepsU9jGUbhQ9dTv`: 3 Important — (a) edit selalu kirim `recalculateKanban: true`, (b) part bisa di-repoint walau sudah ada scan, (c) badge unplanned disintesis dari `status`. Fix round masuk di `61eecc0` (targeted 7/7); re-review `ses_dd3ebee93ffeY3Pl1gjf0w3K4M` clean. Lanjut T8. Catatan: full frontend suite punya 12 failure `.js` module-not-found yang sudah ada sebelum T7; targeted 5/5, typecheck, build hijau.
3. T8 — print/scan compat transition. Pastikan hanya print server yang mengeluarkan `kanbanId` untuk kartu produksi; preview/test-print tetap ditolak.
4. T9 — dashboard/queue alignment. Periksa `frontend/src/lib/dashboardScanState.ts` dan queue UI; jangan hapus perubahan dashboard yang belum di-commit.
5. T10 — verifikasi akhir: backend `tsx --test tests/*.test.ts`, frontend `tsx --test tests/*.test.ts`, `tsc -b --pretty false`, `vite build`, smoke di `public` DB dan port `4000`/`5173`. **Wajib cek daftar "Verifikasi fungsi scan" di bawah.** Rekam bukti di laporan.

## Verifikasi fungsi scan (wajib besok)

**Laporan user 2026-11-30 ~17.58:** "`aku coba scan hasilnya masih ga masuk antrian`". Root cause **belum** ditentukan. User meminta ditunda besok. Jangan langsung fix; jalankan systematic-debugging: kumpulkan error UI/API, waktu scan, payload/QR yang dipakai, baris `KanbanScanEvent`/`QueueItem`/`ProductionRequest` di `public`, lalu tentukan layer yang gagal baru perbaiki.

Evidence awal yang sudah dikumpulkan: backend port `4000` dan frontend `5173` aktif; proses backend `tsx watch src/server.ts` me-restart child jam 17.41.12, jadi kode T6/T7 sudah termuat. Belum ada query DB atau reproduksi. Tidak ada perubahan kode untuk bug ini.

Jangan anggap scan selesai hanya karena test hijau. Cek satu per satu terhadap kode dan smoke di DB `public`, port `4000`/`5173`:

1. Scan Assy kanban valid membuat **satu `QueueItem` langsung**, tanpa `ProductionRequest` pending baru. Perintah produksi tetap `partNumber/model/line/qty/shift`.
2. Hanya komponen BOM `Sub_Assy` yang masuk auto queue di jalur legacy. Nut/bolt/press/child part tidak menjadi `QueueItem`. Jalur collect Assy membuat tepat satu item, tanpa explode child.
3. `kanbanId` unik per kartu fisik. Scan ulang `kanbanId` sama → 409, tanpa `QueueItem`/event/counter baru. Kartu berbeda dengan part sama → dua `QueueItem` terpisah.
4. QR lama tanpa `kanbanId` → 422 `Kanban lama tanpa kanbanId. Cetak ulang kanban.` Jalur part-number polos juga kena 422. Payload dengan key `preview` apa pun → 422 `Kanban preview tidak dapat discan. Cetak ulang kanban.`
5. Print server yang mengeluarkan `kanbanId` (`randomUUID()`), tersimpan di `CompletedBox.kanbanId`. Preview/test-print tidak boleh diterima sebagai scan produksi.
6. Mapping shift Jakarta: Shift 1 → Shift 2 hari sama; Shift 2 → Shift 1 hari berikutnya. Di luar window aktif `ShiftConfig`, overlap, atau konfigurasi ambiguous → 400 dengan pesan jelas. Jam `7:00` diterima; `24:00` hanya sebagai end.
7. Scan melebihi sisa plan → diterima, `planStatus = over_plan`, counter `overPcs`/`overKanban` naik. Tanpa plan cocok → diterima, `planStatus = unplanned`. Tidak ada penolakan rutin.
8. Transaksi atomik: dedup advisory lock, row lock plan, event + queue + audit + counter dalam satu transaksi. SSE publish **setelah commit**; 4xx/replay tidak publish. Snapshot SSE menampilkan scan Assy collect terbaru.
9. Supplier scan, HID/manual scan, auth, rate limit, idempotency, dan BOM existing tidak berubah. Tidak ada klaim scanner/kamera fisik.
10. Master qty/packaging satu sumber lewat `backend/src/lib/kanbanMaster.ts`; UI tidak hitung `planKanban` sendiri.

Jika ada yang tidak cocok, catat sebagai temuan, jangan diam-diam ubah perilaku di luar scope task berjalan.

## Aturan yang masih mengikat

- Dilarang push/upload ke GitHub. User yang update GitHub sendiri.
- Dilarang schema `wpc_audit`, worktree/branch trial, port `4100`/`5123`.
- TDD untuk perubahan perilaku. Review tiap task sebelum lanjut.
- Jangan klaim scan scanner/kamera fisik; tidak ada pengujian hardware.
- Jangan reset DB. Jangan restart backend tanpa perlu.
- Perubahan dashboard di `frontend/src/components/dashboard/ScanQueueStatus.tsx`, `frontend/src/pages/dashboard/DashboardPage.tsx`, `frontend/src/styles/pages.css`, `frontend/vite.config.ts` masih uncommitted dan bukan bagian task ini.

## Cara lanjut besok

Buka sesi/workspace ini, lalu beri prompt:

```text
Baca docs/superpowers/handoffs/2026-12-01-collect-plan-auto-queue-resume.md.
Lanjutkan dari "Task berikutnya" dan wajib cek "Verifikasi fungsi scan". Jangan push ke GitHub.
```

Eksekusi otomatis sudah disetujui dan dibuat. Windows scheduled task `WPC Collect Plan Resume (one-shot)` ber-trigger `AtLogOn` untuk user `aai-welding-fit\hp envy`. Task menjalankan `opencode run --session ses_e038976fdffevPGP4x7kIJVhLb` dengan prompt handoff ini, lalu menghapus dirinya sendiri setelah selesai. Log: `C:\Users\HP ENVY\AppData\Local\Temp\opencode\wpc-resume-login.log`.

Cara matikan sebelum login berikutnya:

```powershell
Unregister-ScheduledTask -TaskName 'WPC Collect Plan Resume (one-shot)' -Confirm:$false
```

Task hanya jalan sekali. Jika sesi OpenCode sudah berakhir/terhapus, `--session` bisa gagal; fallback: prompt manual seperti di atas.
