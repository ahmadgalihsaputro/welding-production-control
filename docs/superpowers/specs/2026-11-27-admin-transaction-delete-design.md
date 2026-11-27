# Admin Transaction History Deletion — Design

Tanggal: 2026-11-27

## Tujuan

Menu **Transaction Report** harus menampilkan transaksi nyata dari database `public`, bukan data contoh. Admin harus bisa menghapus baris transaksi trial. Penghapusan juga membatalkan efek stok transaksi itu dan meninggalkan jejak di AuditLog.

## Cakupan

Termasuk:

- Mengganti sumber data `TransactionReportPage` dari `transactionRows` mock ke endpoint ledger.
- Endpoint admin-only `DELETE /api/report/transactions/:id`.
- Pembatalan efek stok dan perbaikan saldo ledger berikutnya.
- Catatan AuditLog untuk setiap penghapusan.
- Konfirmasi hapus memakai `<dialog>` native.
- Test backend dan frontend mengikuti pola repo yang ada.

Tidak termasuk:

- Menyambungkan Production Report, NG Report, dan Material Usage Report ke database.
- Perubahan schema Prisma.
- Migrasi data lama.
- Push atau upload ke GitHub.

## Audit Awal

- `InventoryReportPage` sudah memakai `/inventory/stock` dan `/inventory/ledger`.
- `TransactionReportPage` memakai `transactionRows` di `frontend/src/data/mock.ts`.
- Backend `GET /api/report/transactions` sudah membaca `LedgerEntry` dan mengembalikan 3 baris live.
- `ProductionReportPage` dan `NgReportPage` memakai `localStorage` plus data mock; tabel DB mereka kosong.
- `MaterialUsagePage` memakai `materialUsageRows` mock, walau endpoint DB tersedia.

## Perilaku Backend

Endpoint: `DELETE /api/report/transactions/:id`

Izin: hanya `role = 'admin'`. Role lain mendapat `403`; tanpa token mendapat `401`.

Satu transaksi database:

1. Cari `LedgerEntry` berdasarkan `id`. Jika tidak ada, kembalikan `404`.
2. Hitung stok baru: `stockItem.store - ledgerEntry.qty`.
3. Jika stok baru negatif, kembalikan `400` dan jangan ubah apa pun.
4. Hapus `LedgerEntry` itu.
5. Update `StockItem.store` ke stok baru dan hitung ulang `status` lewat helper `stockStatus`.
6. Kurangi `balance` semua `LedgerEntry` setelah baris yang dihapus untuk part number sama sebesar `qty` baris yang dihapus. Ini menjaga saldo berjalan tetap konsisten tanpa menambah baris kompensasi.
7. Tulis `AuditLog` berisi identitas transaksi, part number, qty, dan nama admin.
8. Kembalikan ringkasan hasil penghapusan.

Helper murni `planLedgerDeletion(entry, stock)` dipakai untuk menghitung stok baru dan delta saldo. Helper ini diuji langsung.

## Perilaku Frontend

- Hapus impor `transactionRows`.
- Ambil data dengan `listLedger()` dari `inventoryApi`.
- Filter berdasarkan tipe transaksi, teks bebas, dan tanggal jika mudah didukung oleh bentuk `LedgerEntryRecord`.
- Kolom menampilkan referensi/waktu, part number, tipe, qty, saldo, dan user.
- Tombol **Hapus** hanya dirender saat `auth.user.role === 'admin'`.
- Tombol membuka `<dialog>` modal native lewat `showModal()`.
- Dialog memakai `aria-labelledby`, judul yang jelas, `autofocus` pada **Batal**, dan `<form method="dialog">`.
- Dialog tidak memakai `role="dialog"`, `aria-modal`, focus trap manual, atau handler Esc buatan.
- Tombol konfirmasi mengirim `DELETE`, lalu memuat ulang daftar.
- Error ditampilkan di halaman; loading state mencegah klik ganda.
- Memakai kelas `.confirm-dialog` yang sudah ada di `frontend/src/styles/components.css`; CSS modal dan `::backdrop` tidak perlu ditambah.

## Test

Backend:

- `planLedgerDeletion` menghitung stok baru dan delta saldo.
- Helper menolak stok negatif.
- Source route memuat `requireRole('admin')`, `delete`, `auditLog.create`, dan penyesuaian `balance`.

Frontend:

- Halaman mengimpor `listLedger`, tidak lagi mengimpor `transactionRows`.
- Halaman memakai peran admin untuk mengontrol tombol hapus.
- Halaman memakai `<dialog>` dan `showModal()` untuk konfirmasi.

Verifikasi akhir: test backend, test frontend, typecheck, build, `git diff --check`. Tidak ada penghapusan data live saat verifikasi.

## Risiko

- Penghapusan bersifat permanen untuk baris ledger. AuditLog menyimpan jejak admin.
- Stok dihitung dari nilai saat ini. Jika ada perubahan stok di luar ledger, hasil pembatalan mengikuti stok saat ini.
- Saldo ledger setelah baris dihapus disesuaikan, tetapi baris sebelum penghapusan tidak diubah.
