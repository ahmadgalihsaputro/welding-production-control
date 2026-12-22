# Desain Editor Tata Letak Visual Kanban

## Tujuan

Administrator bisa mengubah bentuk visual Kanban: posisi QR, ukuran QR, jenis font, ukuran font, jarak antar huruf, dan jarak antar baris. Preview menampilkan satu label dengan ukuran label akhir. Preview, uji cetak, dan cetak produksi memakai renderer yang sama.

## Keputusan

- Pengaturan bersifat global, disimpan di `AppSetting` key `printing` sebagai field `labelLayout`. Tidak ada editor per konfigurasi Kanban.
- Ukuran label tidak diubah oleh editor. `labelSize` tetap dari dropdown `Pengaturan > Printing`.
- Preview selalu memakai `labelSize`, walaupun `printMode = a4_4up`. Kertas uji Epson tetap A4 4-up.
- Cetak A4 4-up dibuat dari PNG label `labelSize` yang sama dengan preview, lalu diskalakan ke 4 sel. Tidak ada renderer kedua.
- QR bisa digeser langsung di preview dan bisa diisi lewat input angka.
- Satu `fontSize` menjadi dasar semua teks. Perbandingan antar teks tetap mengikuti renderer lama.
- Hak edit: `admin` dan `leader`. Operator tidak melihat editor.
- Printer thermal belum diputuskan. Desain tidak bergantung pada thermal.

## Field `labelLayout`

Semua nilai memakai koordinat kanvas referensi lebar `900 px`, origin kiri-atas. Ini menghindari konversi satuan yang berbeda tiap ukuran label.

| Field | Tipe | Default | Batas | Arti |
| --- | --- | --- | --- | --- |
| `qrX` | number | 480 | 0–900 | Posisi kiri QR |
| `qrY` | number | 390 | 0–label height | Posisi atas QR |
| `qrSize` | number | 380 | 80–600 | Sisi QR |
| `fontFamily` | enum | `sans-serif` | `sans-serif`, `serif`, `monospace` | Jenis font |
| `fontSize` | number | 28 | 14–64 | Ukuran font dasar |
| `letterSpacing` | number | 0 | -2–12 | Jarak antar huruf |
| `lineSpacing` | number | 74 | 30–140 | Jarak antar baris detail |

Default di atas mereproduksi tampilan saat ini pada label `100x150`.

## Perbandingan ukuran font

`fontSize` dipakai sebagai dasar. Renderer mengalikan dengan rasio tetap:

| Elemen | Rasio |
| --- | --- |
| `WPC · KANBAN` | 40/28 |
| Jenis Kanban | 26/28 |
| Part number | 54/28 |
| Model · line / process | 30/28 |
| Label detail | 24/28 |
| Nilai detail | 28/28 |
| Catatan QR | 22/28 |

## Perubahan file

- `backend/src/lib/printingSettings.ts`: skema `labelLayout` dengan `.default()`, default nilai, normalisasi nilai lama.
- `backend/tests/printingSettings.test.ts`: test nilai lama dan nilai baru.
- `frontend/src/lib/kanbanLabelLayout.ts`: tipe, batas, clamp, konversi drag, perbandingan font. File baru.
- `frontend/tests/kanbanLabelLayout.test.ts`: test murni untuk clamp dan konversi drag. File baru.
- `frontend/src/lib/settingsApi.ts`: ekspor tipe `LabelLayout`, field baru di `PrintingSettings`.
- `frontend/src/lib/kanbanLabelImage.ts`: renderer menerima `layout`, memakai posisi QR, ukuran QR, font, jarak huruf, jarak baris. `createA4SheetPng` menerima `labelSize` dan `layout`.
- `frontend/tests/directPrint.test.ts`: test sumber renderer dan pemanggil.
- `frontend/src/components/ui/KanbanLabelPreview.tsx`: preview satu label, ukuran mengikuti `labelSize`, drag QR bila diaktifkan.
- `frontend/src/pages/settings/PrintingPage.tsx`: editor tata letak, input angka, drag callback, preview memakai `current`, uji cetak memakai `settings`.
- `frontend/src/pages/production/ProductionQueuePage.tsx`: spool produksi meneruskan `labelSize` dan `layout`.
- `frontend/tests/directPrint.test.ts` dan test terkait: jaga parity preview, uji cetak, dan produksi.

## Alur data

```text
AppSetting.printing.labelLayout
  -> GET /api/settings/printing
  -> PrintingPage state `current` (pending saat belum disimpan)
  -> KanbanLabelPreview (preview live satu label)
  -> createKanbanLabelPng(data, qrCanvas, labelSize, layout)
  -> createA4SheetPng(data, qrCanvas, labelSize, layout)
  -> POST /api/printing/spool { printerId, pngBase64 }
```

`body POST /printing/spool` tetap `{ printerId, pngBase64 }`. Mode dan copies tetap dibaca backend dari `AppSetting`.

## Risiko

- `ctx.letterSpacing` tidak didukung browser lama. Renderer tetap satu jalur; hasil cetak dan preview sama.
- Drag QR bisa menimpa teks. Tidak ada validasi benturan. Administrator bertugas menata visual.
- Preview satu label tidak menunjukkan pembagian 4 sel pada kertas A4. Akan ditambah catatan text bahwa uji cetak masih A4 4-up.
- Ukuran QR, font, dan teks perusahaan belum disetujui secara final. Editor hanya memberi kontrol; tidak menetapkan desain akhir.
