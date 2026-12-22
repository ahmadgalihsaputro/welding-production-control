# Weekly Schedule Robot G Pilot — Tahap 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Pemilik menyetujui desain Tahap 1 untuk ditulis sebagai rencana. Eksekusi belum diizinkan. Seluruh langkah di bawah masih tertunda.

**Goal:** Ganti tampilan alokasi detail dengan dua kartu shift yang menunjukkan PN dan jam per line, tanpa mengubah angka produksi.

**Architecture:** Bentuk model tampilan dari respons preview yang sudah ada atau snapshot tersimpan yang bisa diverifikasi. Render tanggal aktif masing-masing shift dalam satu komponen; halaman detail tetap mengelola rencana dan hasil kalkulasi.

**Tech Stack:** React, TypeScript, CSS proyek, `node:test`, dan `tsx` yang sudah dipakai proyek.

**Spec:** [Pilot Weekly Schedule Assy — Robot G](../spesifikasi/2026-12-19-weekly-schedule-robot-g-pilot-design.md).

## Global Constraints

- Tahap 1 hanya mengubah tampilan detail. Pertahankan Qty Collect, akses histori alokasi, History, serta perilaku tombol hitung.
- Jangan ubah rumus, payload, backend, Master Data, histori, stok, User Skill, atau gate Stage 4. Jangan jalankan migrasi, rilis, staging, atau commit.
- Sumber tampilan adalah seluruh PN Assy yang dipilih dalam rencana. Filter line topbar tidak memengaruhi data atau hasil.
- Pada desktop Shift 1 di kiri dan Shift 2 di kanan. Pada layar sempit kartu bertumpuk tanpa scroll horizontal halaman.
- Tampilkan `Part Number | Pcs | Kanban | Total jam` dan total jam tiap line. Item tanpa alokasi tidak masuk grup shift; kekurangan riil tetap muncul pada kartu `Belum teralokasi`.
- Tahap berikutnya tetap dicatat di spesifikasi. Warning, aturan skill, audit revisi, rilis antrean, dan perubahan scan bukan pekerjaan Tahap 1.

## Review Focus

1. Snapshot menyimpan unit per shift, tetapi menit tersimpan pada setiap baris bisa merupakan agregat harian. Jangan menjumlahkan angka itu sebagai jam per PN.
2. Hari kerja tanpa produksi tetap memiliki tab. Perubahan kalender sesudah draft dibuat tidak menambah tanggal atau memindahkan Qty Collect.
3. Nama line dari rencana bisa berbeda dari Master Data saat ini. Jangan pindahkan baris ke line baru hanya karena master berubah.
4. Pencarian dan pilihan tanggal tidak boleh mengubah subtotal line atau menghilangkan data rencana. Pindah tanggal Shift 1 tidak mengubah pilihan Shift 2.
5. Tabrakan tanggal produksi pada hasil historis tidak boleh menggandakan PN. Bila satu PN memiliki beberapa record sah untuk tanggal/shift yang sama, gabungkan unit yang tercatat sekali per record.

---

## Peta file

| File | Tanggung jawab |
| --- | --- |
| `frontend/src/lib/partShiftView.ts` | Bentuk grup preview dan historis menurut tanggal, shift, dan line. |
| `frontend/src/lib/savedPlanView.ts` | Gunakan validasi snapshot yang sudah ada untuk mengekspos hitungan unit per shift dari data tersimpan. |
| `frontend/src/pages/production/WeeklyPlanShiftCards.tsx` | Dua kartu, pilihan tanggal independen, pencarian lokal, tabel, dan status kosong/historis. |
| `frontend/src/styles/pages.css` | Tata letak kartu dan batas overflow dalam lingkup Weekly Plan. |
| `frontend/src/pages/production/WeeklyPlanDetailPage.tsx` | Gunakan kartu shift baru, ringkas kartu statistika, dan pertahankan alur preview, Qty Collect, dan History. |
| `frontend/src/lib/approvalReleaseView.ts` | Hapus tab harian/backlog; ganti label tab `part` menjadi `Alokasi per Shift`; pertahankan kondisi tab Stage 4. |
| `frontend/tests/partShiftView.test.ts`, `frontend/tests/weeklyPlanStage4Phase5.test.ts` | Uji grup, sumber tanggal, hitungan, dan fallback snapshot. |
| `frontend/tests/weeklyPlanWorkspace.test.ts`, `frontend/tests/weeklyPlanStage4Phase{1,3,4,6}.test.ts` | Sesuaikan assertion struktur halaman dengan tab baru; pertahankan regresi data dan gate. |

## Task 1 — Data per tanggal, shift, dan line

**Files:** `frontend/src/lib/partShiftView.ts`, `frontend/src/lib/savedPlanView.ts`, `frontend/tests/partShiftView.test.ts`, `frontend/tests/weeklyPlanStage4Phase5.test.ts`.

**Interfaces:**

- `buildWeeklyShiftView(lines: WeeklyPlanLine[], preview: WeeklyPlanCalculateResponse | null): WeeklyShiftView`.
- `WeeklyShiftView`: `source: 'preview' | 'saved' | 'none'`, `dates: string[]`, `nonWorkingDates: string[]`, dan `groupsByShift: Record<1 | 2, Record<string, ShiftLineGroup[]>>`. Semua tanggal dalam format `YYYY-MM-DD`.
- `ShiftLineGroup`: `lineName: string`, `rows: ShiftPartRow[]`, `totalMinutes: number | null`.
- `ShiftPartRow`: `partNumber: string`, `pcs: number`, `unitCount: number`, `totalMinutes: number | null`.
- Tambah `s1UnitCount` dan `s2UnitCount` bertipe `number | null` pada `SavedDayRow`. Makna `null`: rincian tidak bisa dibuktikan; `0`: snapshot membuktikan tidak ada unit.

- [ ] **Tulis tes merah untuk preview.** Fixture lima PN Robot G dan satu PN line lain. Shift 1 hanya memuat tiga PN Robot G dengan `78, 39, 39` pcs, `2, 1, 1` Kanban, `60, 30, 15` menit. Assert jumlah `105` menit. Shift 2 berisi subset berbeda. Assert line lain tetap tampil di grupnya, dan PN dengan nol alokasi hilang.
- [ ] **Tulis tes merah untuk tanggal.** Enam tanggal dalam draft, termasuk Sabtu; satu tanggal tidak punya unit, satu ditandai `NON_WORKING_DAY` pada preview. Assert enam tab, status libur hanya pada tanggal tertanda, dan tidak muncul alokasi pada tanggal tersebut. Tanggal kalender baru yang tidak ada dalam rencana tidak ditambahkan. Fixture terpisah memakai lima tanggal.
- [ ] **Tulis tes merah untuk snapshot.** Gunakan snapshot valid dengan 2 Kanban Shift 1 dan 1 Kanban Shift 2. Ubah packaging dan line Master Data di fixture, lalu assert nilai lama dari snapshot/rencana tetap dipakai. Isi menit harian tersimpan yang sama di dua baris; assert jam PN dan subtotal line tetap `null`. Assert snapshot rusak/legacy tidak menghasilkan pembagian pcs atau unit shift palsu. Tambahkan dua record sah dari satu PN dengan tanggal produksi sama; assert kedua unit dihitung sekali ke baris PN yang sama.
- [ ] **Jalankan tes fokus.** Dari `frontend/`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/partShiftView.test.ts tests/weeklyPlanStage4Phase5.test.ts`. Harapkan tes baru gagal karena model/field belum tersedia.
- [ ] **Implementasikan model.** Baca Qty Collect tersimpan untuk daftar hari rencana. Pada preview, status nonkerja berasal dari respons; gunakan `partShiftAllocations` untuk pcs/menit, `s1Units`/`s2Units` untuk Kanban, dan PN/identitas line rencana untuk grouping. Indeks per hari/shift/PN sekali; jangan memindai semua unit untuk setiap baris. Untuk data lama, prioritaskan tanggal produksi dari snapshot valid dan pertahankan tanggal rencana yang kosong. Jika tidak ada preview atau snapshot, gunakan `saved` bila ada agregat historis dan `none` bila belum ada hasil tersimpan.
- [ ] **Jaga akurasi histori.** Gunakan validasi snapshot di `savedPlanView.ts`; hitung jumlah unit dari array unit per shift. Ambil identitas line snapshot jika tercatat dan valid; gunakan line tersimpan sebagai fallback, tanpa Master Data live. Jangan memakai `s1NormalMinutes`/`s2NormalMinutes` sebagai durasi tiap PN: `buildDayAllocationUpdate` menyalin total shift harian ke setiap PN. Tampilkan jam historis sebagai `—` bila rincian tidak tersimpan. Riwayat alokasi lama tetap tersedia.
- [ ] **Jalankan ulang tes fokus.** Harapkan semua lulus. Tinjau kunci baris berdasarkan tanggal/shift/line/PN dan pastikan total jam baru menjumlahkan menit sebelum format jam.

## Task 2 — Kartu Shift 1 dan Shift 2

**Files:** `frontend/src/pages/production/WeeklyPlanShiftCards.tsx`, `frontend/src/styles/pages.css`, `frontend/tests/weeklyPlanWorkspace.test.ts`.

**Interfaces:** `WeeklyPlanShiftCards({ view }: { view: WeeklyShiftView })`; state tanggal dan pencarian hanya milik komponen.

- [ ] **Tulis tes struktur dan skenario browser.** Assert kartu `Shift 1` dan `Shift 2`, kolom yang diminta, dan satu subtotal per grup. Skenario: pilih tanggal berbeda di kedua kartu, cari PN lintas line, periksa subtotal grup tetap merujuk seluruh PN line/tanggal/shift, lalu hapus pencarian dan periksa baris kembali.
- [ ] **Jalankan tes fokus.** Dari `frontend/`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanWorkspace.test.ts`. Harapkan tes baru gagal karena kartu belum ada.
- [ ] **Bangun kartu.** Tanggal awal adalah tanggal pertama yang tersedia; pertahankan pilihan jika masih ada, dan reset ke tanggal pertama jika revisi menghapus tanggal terpilih. Render isi tanggal aktif saja. Pencarian mencocokkan line/PN tanpa membedakan huruf besar-kecil; jangan menghitung ulang subtotal dari hasil pencarian. Jika data kosong, bedakan belum dihitung, tanggal libur, tidak ada alokasi, dan hasil pencarian kosong. Beri nama navigasi tanggal per shift, akses keyboard, dan penanda pilihan yang dapat dibaca teknologi bantu.
- [ ] **Tata layout.** Tambahkan kelas yang hanya berlaku untuk kartu Weekly Plan. Gunakan grid dua kolom di desktop, satu kolom pada breakpoint halaman yang sudah dipakai, dan scroll lokal untuk deret tanggal/tabel yang lebar. Jangan ubah komponen `Tabs` global untuk pekerjaan ini.
- [ ] **Jalankan ulang tes struktur.** Harapkan semua lulus. Uji browser dengan 5 dan 6 hari, 320–375 px dan desktop, serta data sintetis 33 line/330 PN. Cek bahwa seluruh grup tersedia melalui pencarian dan hanya tanggal aktif yang dirender pada tiap kartu.

## Task 3 — Integrasi halaman detail dan verifikasi

**Files:** `frontend/src/pages/production/WeeklyPlanDetailPage.tsx`, `frontend/src/lib/approvalReleaseView.ts`, `frontend/tests/weeklyPlanWorkspace.test.ts`, tes Phase 1/3/4/6 sesuai peta file.

**Interfaces:** `getWeeklyPlanDetailTabs(stage4Enabled, hasSavedAllocation)` tetap dipakai; `value: 'part'` tetap, label menjadi `Alokasi per Shift`. Halaman meneruskan `buildWeeklyShiftView(plan.lines, result)` ke kartu hanya saat tab alokasi dibuka.

- [ ] **Tulis tes merah integrasi.** Assert daftar tab memuat Qty Collect, Ringkasan Kalkulasi, Alokasi per Shift, dan History; tidak memuat Alokasi Harian atau Backlog. Assert tab Riwayat Alokasi masih muncul bila ada data tersimpan dan tab operasi masih tersembunyi saat gate terkunci. Assert blok `Ringkasan Mingguan` dan `Per Line (Agregat Mingguan)` hilang, kartu `Belum teralokasi` hanya saat total positif, dan tombol preview tidak menambah parameter persist.
- [ ] **Jalankan tes fokus.** Dari `frontend/`: `node ../backend/node_modules/tsx/dist/cli.mjs --test tests/weeklyPlanWorkspace.test.ts tests/weeklyPlanStage4Phase1.test.ts tests/weeklyPlanStage4Phase3.test.ts tests/weeklyPlanStage4Phase4.test.ts tests/weeklyPlanStage4Phase5.test.ts tests/weeklyPlanStage4Phase6.test.ts tests/weeklyPlanPreview.test.ts`. Harapkan assertion navigasi baru gagal sebelum integrasi.
- [ ] **Pasang kartu dan rapikan ringkasan.** Hapus panel Alokasi Harian, panel Backlog, dan teks rincian di bawah kartu Ringkasan. Pertahankan pesan kesalahan/empty state. Tampilkan angka backlog yang sudah dihitung hanya jika positif. Pertahankan tautan pengaturan, History, status gate, Riwayat Alokasi, serta semua handler operasi. Sesuaikan tes yang hanya mencari markup tab lama; jangan melemahkan tes konservasi angka, snapshot, dan gate.
- [ ] **Verifikasi.** Ulangi tes fokus, lalu `npm test`, `npm run typecheck`, dan `npm run build` dari `frontend/`. Cek `git diff --check`. Uji browser pada fixture Robot G tiga dari lima PN terjadwal, fixture 33 line/330 PN, rencana historis, dan kondisi beda pilihan topbar. Pastikan fixture tidak menulis DB produksi dan tidak memakai endpoint persist/approve/release.
- [ ] **Dokumentasikan hasil.** Catat angka lulus dan temuan per tugas di `PROGRESS.md`; catat langkah berikutnya di `NEXT-STEP.md`. Tutup Tahap 1 hanya setelah bukti browser dan regresi tersedia. Jangan mulai Tahap 2 atau membuka gate tanpa arahan pemilik.
