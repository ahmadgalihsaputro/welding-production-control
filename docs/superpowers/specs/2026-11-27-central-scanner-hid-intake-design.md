# Desain: Penerimaan Scan HID Terpusat lewat Device Management

## Intent

Scanner yang sudah terdaftar di Device Management harus bisa mengirim QR dari halaman WPC mana pun selama aplikasi aktif. Operator tidak membuka Supplier Queue, Assy, atau Sub Assy lebih dulu. Backend tetap menentukan tujuan dari isi QR.

HP + Code to PC hanya perangkat uji. Desain ini memakai jalur keyboard/HID generik, bukan jalur khusus HP atau Code to PC. Scanner Bluetooth, USB, dan wireless HID memakai jalur yang sama. Scanner jaringan/API nantinya cukup memanggil endpoint yang sama lewat adapter; endpoint baru tidak dibuat sekarang.

## Goals

- Penerima HID global hidup di shell aplikasi yang sudah login.
- Prefix pairing `SCN-D5885F64|<QR>` dikenali. Kode mentah dikirim ke `POST /api/scan`; backend yang memisahkan prefix.
- Pairing divalidasi backend terhadap Device bertipe `Scanner` yang `online`.
- Aktivitas scan memperbarui `Device.lastSeen`.
- Satu pemindaian tidak menghasilkan request ganda.
- QR Supplier, Sub Assy, dan Assy tetap di-routing backend.
- Device Management tetap satu-satunya tempat registrasi, pairing, status, dan petunjuk scanner.
- Tidak ada menu, halaman, atau fitur baru yang terlihat.

## Non-goals

- Tidak menambah endpoint scan baru.
- Tidak mengganti `POST /api/scan`.
- Tidak membuat halaman Scanner Input, Scanner Listener, Supplier Scanner, Assy Scanner, atau Sub Assy Scanner.
- Tidak menambah kolom `Device` atau migrasi database.
- Tidak membuat transport jaringan langsung untuk scanner HID.
- Tidak mengubah aturan Master Part, Master Kanban, validasi QR, atau aturan stok.
- Tidak mengubah perilaku form manual di Supplier Queue.

## Anti-goals

- Connect/Disconnect dianggap bukti scanner benar-benar terhubung.
- Scan masuk Supplier Queue hanya karena operator berada di halaman Supplier Queue.
- Keyboard biasa salah dikenali sebagai scan.
- Dua tab atau Enter berulang membuat dua `MaterialRequest` supplier.

## Constraints

- Backend berjalan di `http://127.0.0.1:4000/api`, frontend di `http://127.0.0.1:5173/`.
- Database sumber nyata: `postgresql://postgres:123456@localhost:5432/wpc?schema=public`.
- Tidak memakai `wpc_audit`, port `4100`, port `5273`, worktree, atau branch trial.
- Tidak push ke GitHub. Commit lokal boleh.
- TDD: test gagal lebih dulu, lalu implementasi, lalu verifikasi penuh.
- `POST /api/scan` sudah memakai JWT dan `scanRoles`. Tidak diubah menjadi publik.
- `Device.status` adalah status administratif. `Device.lastSeen` adalah bukti aktivitas terdeteksi.
- Pairing code adalah kredensial scanner. Tidak dicocokkan ke id atau nama device.

## Keadaan sekarang

- `backend/src/routes/scan.ts:52-117` sudah menerima `code`, `pairingCode?`, dan `idempotencyKey?`.
- `backend/src/routes/scan.ts:61-80` sudah memisahkan prefix, memvalidasi pairing, dan memperbarui `lastSeen`.
- `backend/src/lib/scan.ts:126-157` sudah menentukan tujuan dari payload Kanban atau part number.
- `backend/src/lib/scan.ts:159-293` sudah memvalidasi Kanban, Master Part, Master Kanban, dan duplikasi produksi dengan advisory lock.
- `backend/src/lib/scan.ts:301-390` sudah membuat `MaterialRequest` supplier. Proteksi duplikasi hanya memakai `idempotencyKey` dari klien.
- `frontend/src/components/layout/AppShell.tsx:42-48` sudah punya pola listener `keydown` global.
- `frontend/src/pages/material/SupplierQueuePage.tsx:75-123` satu-satunya input `/api/scan` saat ini.
- `frontend/src/pages/users/DevicesPage.tsx:289-296` memakai label Connect/Disconnect hanya untuk mengubah `status`.
- `frontend/src/pages/users/DevicesPage.tsx:278` sudah menampilkan `lastSeen`.

## Approaches

1. **Listener HID minimal di `AppShell` (dipilih).** Memakai `pairingCode` dan `status` Device yang ada. Prefix `SCN-...|` jadi pemicu. Klien mengirim kode mentah ke `/api/scan`. Backend menambah idempotensi otomatis berbasis waktu untuk Supplier Queue. Tidak ada migrasi atau menu baru. Trade-off: terminator dan ambang deteksi memakai default aman di kode, bukan field per device.
2. **Konfigurasi Device penuh.** Menambah `scanEnabled`, `inputMode`, `terminator`, dan `detectionMs` ke `Device` serta form Device Management. Lebih fleksibel, tapi butuh migrasi, API, validasi, dan UI baru di menu yang sama. Trade-off: lebih banyak permukaan perubahan untuk kebutuhan yang belum ada.
3. **Adapter transport jaringan dulu.** Menambah endpoint dan lapisan transport untuk scanner network. Trade-off: keluar dari batas endpoint `/api/scan` tetap dan menunda kebutuhan HID yang aktif dipakai sekarang.

Pilihan: pendekatan 1. Alasan: menutup kebutuhan inti dengan perubahan paling kecil dan mempertahankan Device Management sebagai pusat tunggal.

## Rincian desain

### Frontend: penerima HID global

Kontrak request: listener mengirim `code` mentah, termasuk prefix `SCN-...|`. Tidak ada `pairingCode` di body. Backend memanggil `splitScanCode` sebelum routing dan validasi. Ini memakai satu jalur dengan scanner jaringan/API nanti.

Kepemilikan event: scan berprefix yang masuk lewat HID selalu diproses listener global, juga saat input Supplier Queue sedang fokus. `stopPropagation()` pada Enter mencegah `onSubmit` form ikut mengirim. Form manual tetap dipakai hanya untuk input manusia.

- File baru `frontend/src/lib/scannerHid.ts`:
  - Konstanta aman: inter-key maksimal `40 ms`, idle reset `150 ms`, panjang kode minimal `8`, panjang maksimal `2048`, terminator `Enter`.
  - Pola prefix sama dengan backend: `/^(SCN-[A-Z0-9-]+)\s*\|/`.
  - `createHidScanner({ onScan })` mengembalikan `handleKeyDown(event)`.
  - `keydown` dipasang pada fase capture.
  - Abaikan `event.isComposing` atau `event.keyCode === 229` untuk IME.
  - Abaikan kombinasi `Ctrl`, `Alt`, dan `Meta` agar shortcut seperti Ctrl+K tidak tersedot.
  - Buffer hanya karakter single-key yang muncul cepat dan cocok sebagai kandidat prefix.
  - `preventDefault()` dan `stopPropagation()` dipakai setelah kandidat prefix terdeteksi, sebelum Enter.
  - Simpan nilai dan seleksi elemen fokus saat kandidat dimulai. Pulihkan segera setelah prefix lengkap dan Enter dikenali, sebelum request dikirim. Tidak menunggu respons backend; kegagalan tetap muncul sebagai notifikasi.
  - Reset buffer pada Backspace, Tab, Escape, tombol non-karakter selain Enter, atau idle.
  - Enter hanya memicu scan jika buffer memenuhi prefix lengkap, panjang minimal, dan jeda antar-karakter masih dalam batas.
- File baru `frontend/src/hooks/useGlobalScanReceiver.ts`:
  - Memasang listener dari `scannerHid` selama `AppShell` aktif.
  - Memakai `busyRef` agar Enter kedua saat request berjalan diabaikan.
  - Menyimpan sidik jari scan terakhir dan mengabaikan kode yang sama dalam `1500 ms`.
  - Memanggil `scanKanban({ code: raw })` tanpa `pairingCode` dan tanpa `idempotencyKey`. Backend yang membuat kunci supplier.
  - Mengembalikan `notice`, `error`, dan `clearFeedback`.
  - Memakai `describeApiError(error, 'Scan kanban gagal disimpan.')` untuk kegagalan.
- `frontend/src/components/layout/AppShell.tsx`:
  - Memanggil hook di atas.
  - Merender `<Callout>` sukses atau gagal di area shell, sebelum `<Outlet />`.
  - Tidak menambah menu, tab, halaman, atau input.
  - Feedback tidak mengubah fokus operator.
- `frontend/src/pages/material/SupplierQueuePage.tsx` tidak diubah. Form manual tetap memakai kunci idempotensinya sendiri.

### Backend: pairing, lastSeen, dan dedupe supplier

- `backend/src/lib/scan.ts`:
  - Tambah `deriveHidIdempotencyKey({ actorId, pairingCode, code, now, bucketMs })`.
  - Kunci berupa SHA-256 dari actor id, pairing code, kode setelah prefix yang di-`trim()` dan di-`toUpperCase()`, serta bucket waktu `2000 ms`. Normalisasi ini sama dengan `scopedIdempotencyKey`.
  - Fungsi murni; `now` dan `bucketMs` adalah argumen supaya bisa di-test tanpa timer.
- `backend/src/routes/scan.ts`:
  - Pairing tetap diambil dari prefix lebih dulu, lalu body.
  - Device tetap harus `type: 'Scanner'`, `pairingCode` cocok, dan `status: 'online'`.
  - `lastSeen` tetap diperbarui setelah pairing diterima, sebelum routing QR.
  - Cabang supplier: jika tidak ada `idempotencyKey` dari body atau header, pakai kunci turunan HID lalu lewatkan ke `scopedIdempotencyKey` seperti kunci klien.
  - Kunci klien eksplisit tetap lebih prioritas, sehingga form manual tidak berubah.
  - Cabang produksi tetap memakai validasi dan advisory lock yang ada.

### Device Management

- Tidak mengubah schema atau endpoint device.
- Ubah copy di `frontend/src/pages/users/DevicesPage.tsx`:
  - Tombol `Connect`/`Disconnect` menjadi `Aktifkan`/`Nonaktifkan` untuk scanner, atau tetap `Connect`/`Disconnect` untuk printer bila perlu.
  - KPI `Online` diberi catatan status administratif, bukan bukti koneksi.
  - Petunjuk pairing menyatakan status = izin penerimaan; `Terakhir aktif` = scan terakhir yang benar-benar diterima.
  - Hilangkan klaim "tanpa login" karena `/api/scan` tetap butuh JWT.
- `backend/README.md` dan `frontend/README.md` diselaraskan: `/api/scan` butuh token dan peran; prefix `SCN-XXXXXXXX|<QR>` dipakai scanner yang sudah aktif; klaim “tanpa login” dihapus.

### Alur pairing setelah perbaikan

1. Admin mendaftarkan Scanner di Device Management.
2. Backend membuat `pairingCode` unik `SCN-XXXXXXXX` bila belum diisi.
3. Admin menyalin kode itu dan men-set sebagai prefix scanner, misalnya `SCN-D5885F64|`.
4. Admin mengaktifkan device lewat tombol status. Ini membuka penerimaan, bukan klaim koneksi fisik.
5. Scanner mengirim `SCN-D5885F64|<QR>` sebagai ketikan HID cepat ke aplikasi WPC yang aktif.
6. Listener global mengenali prefix, menekan karakter masuk ke form, lalu mengirim kode mentah ke `/api/scan` dengan token pengguna aktif.
7. Backend memisahkan prefix, mencocokkan pairing dengan Device scanner online, memperbarui `lastSeen`, lalu menentukan tujuan dari QR.
8. Notifikasi sukses atau gagal muncul di shell aplikasi. Tidak ada halaman tujuan yang dipaksa.

### Keamanan dan keandalan

- Pairing code tetap kredensial; tidak ada fallback ke id, nama, atau lokasi.
- Device `offline`/`maintenance` ditolak backend dengan pesan yang sudah ada.
- Role tetap divalidasi backend lewat `scanRoles` dan `authorizeScanRole`.
- IME tidak memicu scan.
- Modifier shortcut tidak memicu scan.
- Enter kedua dan kode identik berulang diblokir frontend.
- Dua tab dengan scan supplier identik dalam bucket dua detik menghasilkan satu `MaterialRequest` karena kunci idempotensi deterministik dan constraint unik DB.
- Validasi QR, Master Part, Master Kanban, aturan stok, dan audit log yang ada tidak diubah.

## Testing

Backend:

- Test murni `deriveHidIdempotencyKey`: stabil dalam bucket sama, beda di bucket lain, beda untuk actor/pairing/kode berbeda.
- Test characterization route `/api/scan`: prefix dihapus sebelum routing, pairing aktif diterima, pairing tidak dikenal ditolak, device nonaktif ditolak, dan `lastSeen` diperbarui. Test route boleh memakai mock Prisma mengikuti pola test yang ada.
- Test regresi supplier: kunci turunan dipakai saat klien tidak mengirim kunci, dan kunci klien tetap menang.

Frontend:

- Test murni `scannerHid`: karakter lambat tidak diterima, prefix valid + Enter diterima, Enter tanpa prefix diabaikan, IME diabaikan, modifier diabaikan, idle mereset buffer.
- Test hook/klient: listener mengirim kode mentah ke `/api/scan`, `busyRef` menolak Enter kedua, dan kode identik dalam jendela singkat diabaikan.
- Test source characterization untuk `AppShell` dan `DevicesPage` bila DOM runner tidak tersedia, mengikuti pola `frontend/tests/*.test.ts` yang ada.

Verifikasi penuh:

- Backend: `DATABASE_URL` sumber nyata + `npx --no-install tsx --test tests/*.test.ts`.
- Backend typecheck.
- Frontend: `../backend/node_modules/.bin/tsx --test tests/*.test.ts`.
- Frontend typecheck dan build.
- `git diff --check`.
- Smoke manual dengan HP + Code to PC setelah layanan aktif.

## Rincian yang jadi keputusan builder

- Ambang `40 ms`, idle `150 ms`, jendela duplikat frontend `1500 ms`, dan bucket backend `2000 ms` dipilih sebagai default aman. Bisa diubah di konstanta bila pengujian lapangan menunjukkan perlu.
- Terminator hanya `Enter`. Terminator lain belum didukung karena tidak ada konfigurasi per device.
- Fokus di `contenteditable` sengaja diabaikan agar tidak merusak konten. Input dan textarea tetap didukung lewat snapshot nilai.
- Listener dipasang untuk semua pengguna yang masuk. Backend tetap otoritas izin.
- Tidak ada auto-activation device saat scan diterima. Aktif/nonaktif tetap keputusan admin.
- Scanner jaringan/API nantinya memanggil `/api/scan` dengan bentuk request yang sama; tidak ada endpoint khusus sekarang.

## Out of scope

- Kolom konfigurasi per scanner.
- Endpoint pairing terpisah.
- Transport jaringan bawaan.
- Perubahan alur produksi dan antrian.
- Refactor besar di luar file yang disebut.
- Push ke GitHub.

## Status

Draft setelah builder check. Belum disetujui untuk implementasi.
