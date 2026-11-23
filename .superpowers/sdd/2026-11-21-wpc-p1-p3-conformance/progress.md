# SDD ledger — plan: docs/superpowers/plans/2026-11-21-wpc-p1-p3-conformance.md

Workspace note: `sdd-workspace` failed on this Windows git worktree because the script could not resolve the Windows-style common git dir. Workspace created manually; `task-start` / `task-done` will also be emulated manually if they hit the same defect. Tests and commits still follow the plan.

Pre-flight: Task 2 produces `createQueueItemsForRequest`; Task 6 consumes it — compatible. Task 2 produces `sourceBarcodePayload`; Task 3 reads items without changing that field — compatible. Task 4 produces `ShiftConfigContextValue`; Task 7 consumes only backend `ShiftConfig` and does not depend on frontend planning helpers — compatible. No conflicting interfaces found.

Ruling: Supplier scan accepts `line = null` when no payload or master line exists — user said line data is still being added; rejecting scans would break current work. Cost: some material requests remain unrouted until master data is completed.
Task 1: complete (commits 4744bf2..HEAD, tests: npm test ? 13/13 pass; npm run typecheck ? pass)
Task 2: complete (commits 5026621..HEAD, tests: npm test ? 16/16 pass; npm run typecheck ? pass)
Task 3: complete (commits c0a0c75..HEAD, tests: npm test ? 21/21 pass; npm run typecheck ? pass). RED caught part-number match ignoring area type; fixed before GREEN.
Task 4: complete (commits 336fd36..HEAD, backend tests 21/21 + typecheck pass, frontend shiftConfig test 2/2 + typecheck + build pass). Shift rows now load from /master/shifts into a store consumed by all helpers; localStorage shift key removed.
Task 5: complete (commits 084befa..HEAD, backend tests 25/25 + typecheck pass, frontend typecheck + build pass). Supplier scan creates a waiting request; closing the supplier queue moves stock once. Line accepted as null when master data has none. Superseded by the 2026-11-21-wpc-audit-corrections plan.
Task 6: complete (commits 3340b02..HEAD, backend tests 27/27 + typecheck pass, frontend tests 2/2 + typecheck + build pass). Sub Assy scan creates queue item directly; Assy stays pending for admin allocation. RED caught TS narrowing on part.type; fixed with local partType.
Task 7: complete (commits 7c22e63..HEAD, backend tests 31/31 + typecheck pass, frontend tests 2/2 + typecheck + build pass). Allocation now checks shift capacity and load fairness using cycle time; over-capacity or lopsided requested shift returns 409 with a suggested shift. Admin may omit targetShift for auto-selection.
Task 8: whole-branch review done inline (user chose no subagent). Important finding fixed: POST /production/requests/scan had no scan-role or part-type authorization, so management/wrong operator could create scan requests via QueueContext path. Added authorizeScanCode guard shared by both scan endpoints plus tests. Full suite green: backend 34/34 + typecheck + build, frontend 2/2 + typecheck + build.

Perbaikan temuan review Important+Medium (user menyetujui):
- Race dedup kanban: cek duplikat dipindah ke dalam transaksi dengan `pg_advisory_xact_lock(hashtext(canonical))`; duplikat dilempar sebagai `DuplicateKanbanError` lalu diterjemahkan ke 409.
- Idempotensi scan supplier: `MaterialRequest.idempotencyKey` unik + migrasi `20261121130000_material_idempotency`; kunci diterima dari body atau header `Idempotency-Key`; P2002 dipakai untuk mengembalikan request yang sama.
- Baris lama `sourceBarcodePayload = NULL`: `hasLegacyCompletedSource` membandingkan field stabil dari `CompletedBox.kanban` (tanpa operator dan qty cetak) sebagai fallback.
- Mapping shift: `resolveShiftSlots` membaca angka di nama atau urutan fallback; konfigurasi lebih dari dua shift dibuang; baris aktif diurutkan oleh `start`.
- Overload semua shift: `chooseAllocationShift` menambah warning ketika tidak ada shift feasible.
- Copy stok supplier: `stockCloseCopy` bercabang pada `stockMovedAtScan`; scan tidak mengklaim mutasi ganda, manual receiving mengklaim penambahan saat close.
- Review `cavecrew-reviewer` pass 2: 4 risk Medium. Semua diperbaiki: regex nama shift hanya `Shift 1|2` + dedupe mapping eksplisit; header `Idempotency-Key` divalidasi 8-128 karakter dan di-scope ke `req.user!.id` + kode scan via SHA-256; frontend memakai satu kunci per scan logis dengan fallback saat `crypto.randomUUID` tidak ada, lalu menghapus kunci setelah sukses agar scan berikutnya tetap membuat request baru; copy header/KPI dibuat netral untuk kedua status mutasi.
- Review `cavecrew-reviewer` pass 3: 2 temuan lanjutan (scope pakai `actor.name`, kunci tidak dihapus setelah sukses). Keduanya diperbaiki dan verifikasi ulang hijau.
- Verifikasi: backend 44/44 + typecheck + build; frontend 7/7 + typecheck + build; `prisma validate` lolos dengan `DATABASE_URL` dummy; `git diff --check` bersih.
- Dependency: `xlsx` high tanpa fix; `zod`, `react-router`, `vite`/`esbuild` butuh major breaking. Tidak di-upgrade; keputusan terpisah.
- Skill terpakai: `test-driven-development` (RED→GREEN helper), `verification-before-completion` (suite penuh), `requesting-code-review` + `cavecrew-reviewer` (review branch). Tidak ada skill khusus browser/E2E/performance/security/DB/UAT; item runtime tetap "perlu konfirmasi".
- Commit perbaikan: HEAD (`git log -1`).
