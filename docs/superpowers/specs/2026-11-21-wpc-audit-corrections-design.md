# Desain Singkat — Koreksi Audit WPC

## Maksud

Terapkan temuan audit yang bisa diperbaiki di kode. Alur supplier mengikuti penjelasan user: supply welding scan Kanban di store, scan masuk antreian supplier, admin memproses antreian, baru stok supplier bergerak. Tampilan jadwal mengikuti aturan akses backend dan gaya menu lain.

## Tujuan

- Stok `store` baru berkurang saat admin menutup antreian supplier, bukan saat scan.
- Tombol tulis jadwal hanya muncul untuk role yang diizinkan backend.
- Proteksi dasar backend: rate limit pada login dan scan, CORS dari daftar origin.
- Setiap perubahan didahului test yang gagal, lalu verifikasi suite penuh.

## Bukan tujuan

- Perbaikan hardware fisik; tetap `BLOCKED`.
- `NODE_ENV=production` dan penguatan password DB; itu konfigurasi deployment.
- Kolom `supplierQty` baru di `StockItem`; tidak ada di schema saat ini.
- Perubahan visual selain pemakaian pola `hasRole` dan komponen yang sudah ada.

## Batasan

- Branch `wpc-p1-p3-audit-fixes`, HEAD awal `78941f0`. Tidak push atau merge.
- Semua uji database memakai schema `wpc_audit`. Tidak menulis ke `public`.
- TDD: tulis test, lihat gagal, lalu kode minimal.
- Gunakan komponen dan token UI yang sudah dipakai menu lain.

## Pendekatan yang dipilih

### 1. Stok supplier

- `backend/src/lib/scan.ts`: `createSupplierQueueRequest` hanya membuat `MaterialRequest` berstatus `waiting` dengan `stockMovedAtScan: false`. Tidak memanggil `applyStockMovement` saat scan.
- `backend/src/routes/material.ts`: saat `PATCH /material/requests/:id/status` menutup request supplier (`destination: 'Supplier'`, `kind: 'receiving'`), terapkan `Supply Issue` dengan `delta: -(boxes * pcsPerBox)` dalam transaksi klaim status yang sudah ada.
- Request `receiving` non-supplier tetap memakai `Store In` seperti sekarang.
- Audit dan teks antreian diperbarui supaya menyebut pengiriman dilakukan admin.
- Spesifikasi R8 dan catatan Task 5 disesuaikan.

### 2. Jadwal

- `frontend/src/pages/production/SchedulePage.tsx`: ganti `isAdmin`/`isReadOnly` dengan `const isReadOnly = !hasRole('admin', 'leader')` dari `useAuth`.
- Tombol `Play`, `Hapus`, form tambah, dan `Callout` read-only tetap memakai komponen yang ada.
- Backend tidak diubah; aturannya sudah `admin` dan `leader`.

### 3. H7

- Tambah `express-rate-limit` untuk `/api/auth/login` dan `/api/scan`, dengan batas dari env dan default aman.
- `CORS_ORIGIN` dibaca sebagai daftar origin yang dipisahkan koma; satu origin tetap didukung.
- `.env.example` dan `backend/src/config/env.ts` diperbarui.
- `NODE_ENV` dan password DB tidak disentuh di kode.

## Alternatif yang tidak dipilih

- Menambah kolom `supplierQty` dan UI stok supplier baru: butuh migrasi karena kolom itu tidak ada di schema.
- Hardcode `role === 'admin' || role === 'leader'` di `SchedulePage`: benar, tetapi tidak mengikuti pola `hasRole` di menu lain.
- Rate limiter buatan sendiri tanpa dependency: lebih kecil, tetapi kurang teruji daripada library standar.

## Yang tersisa untuk implementasi

- Test RED untuk tiga area, lalu GREEN minimal, lalu suite penuh backend dan frontend.
- Update teks UI supplier dan spesifikasi R8.
- Verifikasi UI jadwal dengan Edge: operator tidak melihat tombol hapus, admin dan leader melihatnya.
- Verifikasi alur supplier di `wpc_audit`: scan tidak mengubah stok, close admin memotong sekali, close ulang tidak memotong lagi.
