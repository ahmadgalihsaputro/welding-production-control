# WPC Weekly Schedule UX Handoff

## Redesign — 2026-12-18

- List: cari WPP/catatan/PN di backend sebelum pagination, tampilkan line/PN/demand/tanggal/status, pisahkan cancelled dalam history. Klik WPP membuka detail tanpa reload.
- Form: 40 PN per halaman, filter Production Line dan kelengkapan, sticky header dan PN, pilihan halaman, bulk nol terkonfirmasi hanya untuk sel kosong, paste TSV lintas filter/halaman tetap atomik, Enter lintas halaman, Tab/Shift+Tab native. Create/edit menuju detail.
- Detail: Qty Collect tersimpan dan metrik plan selalu terlihat; preview kalkulasi, backlog, alokasi, saved data, approval/release, serta history audit dipisahkan. Label status approved/released/cancelled benar; Stage 4 tetap terkunci.
- Fresh checks: backend unit 326/326 dan frontend 295/295; typecheck/build kedua sisi lulus. Browser gagal dengan `MCP server "domshell" lost its connection: Version negotiation probe failed: ECONNREFUSED`. Tidak ada named before/after screenshot; UI mobile/real dataset tidak diverifikasi.
- Preflight DB gagal aman karena `WPC_TEST_DB=1 wajib.`; DB integration tidak dijalankan. Backend eligibility tetap Robot G Assy aktif; 33-line/330-PN diuji hanya sebagai fixture helper frontend. Tidak ada production write, migrasi, kalkulasi, approval, release, commit, atau push.
- Berikutnya: setelah DOMShell pulih, inspeksi read-only `http://localhost:5174/production/weekly-plan`, ambil screenshot bernama, periksa keyboard/375px/330 PN; jalankan DB tests hanya sesudah guarded `wpc_test_20261212` preflight berhasil.

Date: 2026-12-17

## Scope

Continue read-only verification of Weekly Plan Qty Collect UX. Preserve existing implementation and unrelated workspace changes. Do not perform database or API mutations, save, calculation, persistence, approval, release, migration, commit, or push.

## Current Verification

- Qty Collect grid now has a bounded scroll region, sticky date headers, sticky Part Number row headers, and a sticky corner header.
- A regression assertion covers the grid scroll bounds and sticky date headers.
- Fresh frontend tests: **287/287 passed**.
- Frontend typecheck passed.
- Frontend production build passed. Vite reports the existing mixed static/dynamic import warning for `frontend/src/lib/weeklyPlanApi.ts`.
- PostgreSQL tests were not run during this follow-up.
- DOMShell remains connected, but browser access fails because `chatgpt.com` is not in its origin allow-list. The requested page `http://localhost:5174/production/weekly-plan` was not inspected.

## Unverified

- Visual sticky behavior and horizontal/vertical scrolling in a real browser.
- Responsive behavior at narrow and wide viewports.
- Authenticated list/history/detail data and input behavior.
- Large catalog selection and 33-line/300-Part-Number dataset.
- PostgreSQL persistence and edit behavior.

## Next

1. Restore DOMShell access to `localhost` and `127.0.0.1`, then inspect the authenticated app at `http://localhost:5174/production/weekly-plan`.
2. Keep browser checks read-only; do not save, cancel, calculate, persist, approve, or release.
3. Run guarded PostgreSQL tests only after approved test-database preflight passes.
4. Record any browser or database gap as unverified unless direct evidence proves it.

## Safety

- No database/API mutation, save, calculation, persistence, approval, release, migration/DDL, Stage 4 activation, commit, or push occurred.
- Existing unrelated workspace edits were left untouched.
