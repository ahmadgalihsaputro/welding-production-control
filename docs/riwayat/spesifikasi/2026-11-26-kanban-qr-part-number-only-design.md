# QR Kanban hanya berisi part number

## Konteks

Label Kanban saat ini mencetak QR berisi JSON lengkap (`version`, `partNumber`, `line`, `qty`, `operator`, `shift`, `model`, `storeLocation`, `kanbanType`, `partType`, `process`, `nextProcess`). JSON itu dibuat saat cetak, disimpan di `CompletedBox.kanban`, lalu dipindai untuk membuat `ProductionRequest`.

Pengguna meminta QR hanya berisi part number. Saat QR dipindai, alur produksi tetap jalan (pilihan: "Scan tetap jalan").

## Keputusan

1. **Isi QR**: hanya `partNumber` (trim + uppercase). Satu perubahan di `KanbanLabelPreview.tsx`: `QRCodeCanvas value={data.partNumber.trim().toUpperCase()}`. Semua jalur (preview, uji cetak A4 4-up, spool produksi) memakai `qrCanvas` yang sama, jadi satu perubahan kena ke semuanya.
2. **Data lengkap tetap ada**: JSON lengkap tetap dibuat di `production.ts` dan disimpan di `CompletedBox.kanban`. Teks label tidak berubah. Tidak ada perubahan schema database.
3. **Resolusi scan**: kode polos (bukan JSON Kanban) dikenali sebagai part number. Backend mencari `ProductionPart` aktif bertipe `Assy`/`Sub_Assy`. Kalau tidak ada, kode tetap lewat jalur supplier seperti sekarang.
4. **Sumber data scan**: backend mengambil satu `CompletedBox` untuk part number itu yang belum dipakai, urut `completedAt` terlama. Isi `kanban`-nya dipakai sebagai kode scan efektif. Dari situ model, qty, operator, shift, line, dan proses terbaca persis seperti saat cetak. Aturan validasi, deduplikasi, dan audit tidak diubah.
5. **Penanda terpakai**: `ProductionRequest.barcodePayload` yang sama dengan payload kanonik box menjadi penanda box sudah discan. Query kandidat mengecualikan box tersebut. `kanbanBarcodeSchema` dan fungsi kanonisasi dipakai ulang, bukan ditulis ulang.
6. **Routing**: `getKanbanPartType` tetap murni membaca JSON (test lama tetap hijau). Fungsi resolver async baru dipakai route `/scan` sebelum `authorizeScanRole`, supaya part type dari Master Part tersedia untuk kode polos.
7. **Tidak ada box tersedia**: kembalikan 409 dengan pesan bahwa seluruh box Kanban part itu sudah discan atau belum ada box cetak.

## File yang disentuh

- `frontend/src/components/ui/KanbanLabelPreview.tsx` — nilai QR.
- `backend/src/lib/scan.ts` — resolver kode polos + helper kanonisasi.
- `backend/src/routes/scan.ts` — routing async memakai resolver.
- `backend/tests/qrPartNumberScan.test.ts` — test resolver (kode JSON tidak berubah, kode polos dikenali, box terpakai dilewati, tanpa box → error).
- `frontend/tests/kanbanLabelPreview.test.ts` — test QR memakai part number, bukan payload JSON.
- `docs/superpowers/reports/2026-11-23-kanban-preview-and-direct-print.md` — catatan T85.

## Test

TDD: test baru ditulis dulu dan harus gagal. Lalu implementasi. Verifikasi: backend + frontend, typecheck, build, `git diff --check`. Probe UI 5173 memastikan QR baru tampil di preview dan kartu printer tetap sejajar. Tidak ada klaim QR terbaca tanpa pemindaian fisik.

## Batas

- QR part number tidak membedakan dua box dengan data cetak identik (part, model, qty, operator, shift sama). Kasus ini sudah tidak terbedakan pada QR JSON lama.
- Supplier QR juga berisi part number polos. Jika suatu part number terdaftar sebagai part produksi aktif dan juga barang supplier, jalur produksi yang dipilih. Tidak ada perubahan data master.
- Tidak ada uji cetak fisik atau pemindaian QR dengan scanner sungguhan.
