# Desain Ulang Bentuk Kanban

## Tujuan

Kanban hanya memuat informasi yang dipakai operator. QR lebih kecil dan berada di kanan. Logo perusahaan dan teks `WPC` berada di kiri. Keterangan lain disusun simetris di bawah header.

## Isi Kanban

Header:

- Kiri: logo `aska_icon.png`, teks `WPC` di bawah logo.
- Kanan: QR.

Detail, dua kolom:

- `OPERATOR` / `SHIFT`
- `LINE` / `ITEM`
- `QUANTITY` / `STORE LOC`

Footer:

- Jam print, rata tengah.

Field yang dihapus dari cetakan: tipe kanban, part type, model, process, next process, printer, status. Data itu tetap ada di payload QR.

## Nilai Default Baru

`labelLayout` default berubah:

| Field | Lama | Baru |
| --- | --- | --- |
| `qrX` | 480 | 640 |
| `qrY` | 390 | 60 |
| `qrSize` | 380 | 200 |
| `fontFamily` | `sans-serif` | tetap |
| `fontSize` | 28 | tetap |
| `letterSpacing` | 0 | tetap |
| `lineSpacing` | 74 | tetap |

QR `200 px` pada kanvas referensi `900 px`. Posisi dan ukuran tetap bisa diedit.

## Tata Letak Referensi

Kanvas referensi `900 px` lebar. Origin kiri-atas.

- Logo: `x=48`, `y=48`, `150×75`.
- Teks `WPC`: tengah blok logo, baseline `y=160`, font bold 44.
- QR: `x=640`, `y=60`, sisi `200`.
- Grid detail mulai `y=320`.
- Kolom kiri `x=60`, kolom kanan `x=480`.
- Label field: font 20, warna `#687d94`, huruf besar.
- Nilai field: font bold 30, warna `#112138`.
- Jarak baris memakai `lineSpacing`.
- Jam print: tengah kanvas, baseline `y=830`, font 28.

Rasio font dari `fontSize` dasar 28:

| Elemen | Rasio |
| --- | --- |
| `WPC` | 44/28 |
| Label field | 20/28 |
| Nilai field | 30/28 |
| Jam | 28/28 |

## Jam Print

`KanbanLabelData` mendapat field opsional `printedAt?: string`.

- Format tampilan `HH:mm`.
- Nilai kosong atau tidak valid ditampilkan `--:--`.
- Preview pengaturan memakai waktu sekarang.
- Antrian produksi memakai `printedBox.completedAt`.
- Cetak memakai nilai yang sama dengan preview.

## Preview

- Satu kanban saja. Tidak ada kertas A4 atau area putih kosong.
- Lebar layar maksimum `280px`, tinggi mengikuti rasio label.
- Container preview transparan, tanpa padding kertas.
- Editor tata letak tetap bisa menggeser dan mengubah ukuran QR.

## Batasan

- Ukuran label tidak berubah.
- Renderer, preview, uji cetak, dan spool produksi tetap satu jalur.
- Tidak ada klaim cetak fisik tanpa bukti.
- Printer thermal tetap belum diputuskan.
- Jangan push, jangan merge.
