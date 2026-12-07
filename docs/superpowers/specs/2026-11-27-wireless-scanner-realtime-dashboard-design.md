# Desain: Scanner Wireless Langsung ke API + Dashboard Real-Time

## Intent

Scanner wireless yang terdaftar di Device Management harus mengirim QR langsung ke backend WPC lewat Wi-Fi, tanpa browser WPC di dekat scanner dan tanpa membuka halaman antrean. Backend tetap satu-satunya pihak yang memvalidasi pairing, menentukan tujuan QR, menulis antrean, dan memberi tahu dashboard yang sedang terbuka.

HP dipakai hanya sebagai simulator sementara. Desain ini tidak mengikat ke HP, tidak menambah sistem pairing, dan tidak menjadikan jalur HID sebagai akhir pekerjaan.

## Goals

- `POST /api/scan` menerima `{ pairingCode, code, source: 'wireless' }` dari jaringan LAN tanpa JWT user.
- Pairing code adalah credential perangkat. Device harus bertipe `Scanner` dan `status: 'online'`.
- Principal scanner hanya punya hak operasi scan. Tidak bisa membaca data atau memanggil fungsi lain.
- Wi-Fi API dan Bluetooth/USB HID memakai satu fungsi pemrosesan dan routing backend.
- Audit log mencatat `scannerDeviceId` dan `source`. Identitas operator tidak dikarang.
- `lastSeen` diperbarui hanya setelah pairing diterima.
- `/api/scan/pending` menghitung request yang benar-benar masih pending menurut aturan status antrean.
- SSE mengirim event hanya setelah transaksi scan berhasil di-commit.
- Dashboard memperbarui jumlah antrean dan part terbaru tanpa refresh dan tanpa membuka halaman antrean.
- SSE reconnect memulihkan tampilan dari snapshot data terbaru.
- Simulator HP menjadi alat uji tersembunyi, bukan menu utama.
- Jalur HID yang ada di `fed34f8` tetap berfungsi.
- Akses LAN diaktifkan secara eksplisit. Tidak ada akses internet publik.

## Non-goals

- Tidak membuat endpoint scan kedua.
- Tidak membuat token, API key, user, session, atau credential kedua.
- Tidak membuat menu Scanner, Supplier Scanner, Assy Scanner, atau Sub Assy Scanner.
- Tidak menambah kolom `Device` atau migrasi database.
- Tidak mengubah Master Part, Master Kanban, validasi QR, stok, atau aturan produksi.
- Tidak mengirim `destination` dari client sebagai dasar routing.
- Tidak mengklaim uji scanner fisik atau keterbacaan QR tanpa perangkat nyata.
- Tidak membuka port ke internet publik.

## Anti-goals

- Scan gagal masuk karena backend menunggu JWT user.
- Pairing code bocor lewat URL, log, error, UI, atau localStorage.
- Event SSE terkirim sebelum commit, lalu dashboard menampilkan antrean yang belum ada.
- Dashboard menampilkan angka stale setelah reconnect.
- Dua scan sama menghasilkan dua `MaterialRequest`.
- Scanner mendapat hak admin/leader karena credential-nya diterima.
- HP dianggap sebagai perangkat khusus dalam kode produksi.

## Constraints

- Workspace sumber nyata: `C:\Users\HP ENVY\Downloads\BUILD\welding-production-control`.
- Database sumber nyata: `postgresql://postgres:123456@localhost:5432/wpc?schema=public`.
- Service saat ini: backend `http://127.0.0.1:4000/api`, frontend `http://127.0.0.1:5173/`.
- Tidak memakai `wpc_audit`, port `4100`, port `5123`, worktree, atau branch trial.
- Tidak push ke GitHub. Commit lokal boleh.
- TDD: test gagal lebih dulu, implementasi minimal, lalu verifikasi penuh.
- Device Management tetap satu-satunya pusat registrasi, pairing, aktivasi, status, dan `lastSeen`.
- Pairing code tetap berupa `SCN-XXXXXXXX`, unik, dan dinormalisasi `trim()` + `toUpperCase()` saat diterima.
- `Device.status` adalah status administratif. `lastSeen` adalah bukti aktivitas terdeteksi.
- User JWT tetap diterima untuk HID dan form manual. Device credential hanya berlaku di jalur scan.

## Keadaan sekarang

- `backend/src/routes/scan.ts:53-121` sudah memakai `scanLimiter`, `authenticate`, `requireRole(...scanRoles)`, pairing, `lastSeen`, routing, dan idempotensi.
- `backend/src/lib/scan.ts:141-172` sudah menentukan tujuan dari payload Kanban atau part number.
- `backend/src/lib/scan.ts:225-405` sudah menulis ProductionRequest, QueueItem, MaterialRequest, dan AuditLog.
- `backend/src/routes/scan.ts:38-51` menghitung `pending` dari `ProductionRequest` saja, sehingga Sub Assy yang langsung masuk `QueueItem` tidak terhitung.
- `backend/src/server.ts:5-7` mengikat `127.0.0.1`.
- `backend/src/config/env.ts:16` dan `backend/src/lib/securityConfig.ts` memakai CORS allowlist eksplisit.
- `frontend/src/pages/dashboard/DashboardPage.tsx:101-121` memuat dashboard sekali saat mount/pergantian line. Tidak ada data poll.
- `frontend/src/lib/inventoryApi.ts:137-142` sudah punya `scanKanban()` dan `getScanPending()`.
- Tidak ada SSE, WebSocket, EventEmitter, atau decoder QR di repo.
- `frontend/src/App.tsx` memakai `<Routes>` statis. Route yang tidak ada di `navigation.ts` tidak muncul di sidebar atau tab.
- `frontend/package.json` hanya punya encoder `qrcode.react`, bukan decoder.

## Approaches

1. **Device credential pada endpoint yang ada + SSE + simulator tersembunyi (dipilih).** `POST /api/scan` menerima dua mode autentikasi: JWT user untuk HID/manual, pairing code untuk wireless. Satu fungsi pemrosesan scan dipakai keduanya. SSE satu arah dengan `fetch` stream dan header `Authorization`. Trade-off: scan wireless tidak atribusi ke operator; ini disengaja dan dicatat sebagai identitas device.
2. **JWT user di HP + polling dashboard.** HP menyimpan akun operator dan mengirim Bearer bersama pairing. Atribusi per user kuat. Ditolak karena HP butuh login/session dan bertentangan dengan kebutuhan scanner berjalan tanpa browser WPC.
3. **Endpoint ingest baru + WebSocket.** Endpoint khusus scanner dan dependency WebSocket. Ditolak karena endpoint duplikat, credential kedua, dan lebih banyak permukaan untuk kebutuhan satu arah.

Pilihan user: pendekatan 1.

## Rincian desain

### Backend: autentikasi dan otorisasi device

- `scanSchema` menerima `code`, `pairingCode?`, `idempotencyKey?`, dan `source?` dengan enum `wireless | hid | manual`. Field lain ditolak atau diabaikan sesuai pola Zod existing.
- `source` dari client diterima sebagai bentuk payload, tetapi tidak dipercaya. Backend menurunkan nilai final: tanpa JWT menjadi `wireless`; JWT + prefix menjadi `hid`; JWT + pairing body tanpa prefix menjadi `manual`. Nilai final dipakai audit dan event. Client tidak memakainya untuk routing.
- Middleware baru `authenticateScan` menghasilkan `ScanPrincipal`:
  - Jika header `Authorization` ada, JWT wajib divalidasi oleh `authenticate`. JWT invalid, expired, atau user nonaktif langsung 401. Tidak ada fallback ke pairing wireless.
  - Jika JWT valid, pakai `requireRole(...scanRoles)` seperti sekarang. `kind: 'user'`.
  - Jika tidak ada header `Authorization` sama sekali, baru masuk mode device. Wajib ada `pairingCode` di body. Pairing dinormalisasi, lalu dicocokkan ke `Device` dengan `type: 'Scanner'`, `pairingCode`, `status: 'online'`. `kind: 'device'`.
  - Jika tidak ada header dan tidak ada pairing, 403 dengan pesan yang tidak mengulang credential.
  - Setelah mode device dipilih, jika prefix `SCN-...|` dan `pairingCode` body sama-sama ada tetapi berbeda setelah normalisasi, tolak 400 dengan pesan `Pairing code pada prefix berbeda dengan pairing code di body.` Tidak memilih salah satunya diam-diam.
  - Di mode device tanpa konflik, prefix atau body yang tersedia dipakai sebagai credential. Di mode user, prefix tetap dipakai untuk validasi pairing, bukan untuk menjadi credential auth.
- Pairing code dinormalisasi di dua sisi: input di-`trim()` + `toUpperCase()`, dan perbandingan database memakai `mode: 'insensitive'`. Saat admin menyimpan pairing baru atau mengubahnya, nilai disimpan uppercase. Tidak ada migrasi; kode lama tetap dikenali.
- Principal device hanya punya `canScan: true`. Tidak ada `role` user, tidak ada akses ke endpoint lain, dan tidak boleh memanggil `requireRole`.
- `authorizeScanRole` diperluas menjadi `authorizeScanAccess(principal, partType)`:
  - principal user memakai aturan role existing.
  - principal device diizinkan untuk semua `partType`, karena backend yang menentukan tujuan dari QR.
- `actor` internal berupa `{ id, name, kind, scannerDeviceId?, source }`. Untuk device, `id = device.id`, `name = device.name`, `requester` tidak memakai nama operator.
- `lastSeen` diperbarui setelah device diterima, sebelum routing QR, seperti perilaku sekarang.
- Error pairing tidak menampilkan pairing code penuh. Pakai pesan generik, misalnya `Scanner tidak terdaftar atau tidak aktif di Device Management.`
- `pairingCode` tidak pernah dimasukkan ke URL, query string, log, atau kunci rate-limit plaintext.
- Endpoint selain `/api/scan` tetap memakai `authenticate` biasa. Pairing code tidak dapat membuka `/api/users`, `/api/dashboard`, `/api/material`, `/api/production`, atau SSE.

### Backend: satu jalur pemrosesan scan

- Ekstrak satu fungsi `processScanRequest(input)` yang dipanggil oleh semua transport scan.
- Input berisi `principal`, `rawCode`, `source`, `idempotencyKey?`, dan `now`.
- Fungsi melakukan, berurutan:
  1. `splitScanCode(rawCode)`; prefix lebih prioritas daripada body `pairingCode`.
  2. Validasi mode auth, konflik prefix/body, dan pairing / user principal.
  3. Perbarui `lastSeen` untuk device.
  4. `resolveKanbanScanCode(scanned.code)`.
  5. `authorizeScanAccess(principal, partType)`.
  6. Tulis ProductionRequest/QueueItem atau MaterialRequest lewat helper existing.
  7. Tulis AuditLog dengan `scannerDeviceId` dan `source` di `detail`.
  8. Setelah semua await selesai dan transaksi ter-commit, panggil `publishScanEvent()`.
- HID, wireless API, dan form manual memanggil fungsi yang sama. Tidak ada routing duplikat frontend maupun backend.
- `POST /api/production/requests/scan` legacy tetap berdiri, memakai validasi lamanya, dan tidak perlu dipaksa lewat `processScanRequest()`. Setelah commit sukses, jalur ini tetap memanggil `publishScanEvent()` yang sama supaya dashboard tidak stale. Ini keputusan builder untuk memenuhi “semua scan berhasil” tanpa mengubah aturan legacy.

### Backend: rate limit dan masking

- `scanLimiter` memakai kunci `${req.ip}:${sha256(authHeader ?? pairingCodeFromPrefix ?? pairingCodeFromBody ?? '')}`. Prefix HID ikut diekstrak sebelum hashing, sehingga scanner berbeda tidak jatuh ke kunci `${ip}:` yang sama. Tidak menyimpan Bearer token atau pairing code mentah di memory.
- Walkthrough dan error rate limit tidak mengulang kredensial.
- Morgan tidak diubah untuk mencetak body. Jika ada logging tambahan, kredensial wajib di-mask.
- Device Management boleh menampilkan kode penuh hanya di form edit/registrasi admin dengan aksi salin. Di tabel daftar dan tempat lain, tampilkan bentuk mask.
- `GET /api/scan/devices` tetap mengembalikan kode penuh, tetapi dibatasi ketat ke `leader` dan `admin`, yaitu role yang benar-benar membuka `/material/supplier-queue` dan memakai form manual. Operator scan tidak mendapat endpoint ini. Role management/dashboard juga tidak memanggilnya. Ini keputusan builder: menyembunyikan kode di endpoint ini akan merusak scan manual, tetapi memberikannya ke semua `scanRoles` terlalu luas.

### Backend: audit

- `AuditLog.detail` bertipe `String` dan saat ini tampil apa adanya di dashboard serta daftar aktivitas. Jangan mengubahnya menjadi JSON mentah.
- Tambahkan suffix ringkas yang masih bisa dibaca manusia, bukan kolom baru, misalnya ` | scannerDeviceId=<id>; source=wireless; actorKind=device`.
- `scannerDeviceId`: id Device saat principal device.
- `source`: nilai final yang diturunkan backend, bukan klaim client.
- `actorKind`: `device | user`.
- `pairingCodeMasked`: hanya jika perlu, dengan format yang menyembunyikan sebagian besar kode.
- Untuk principal user, `userId` tetap seperti sekarang. Jangan mengisi `scannerDeviceId` dengan id user.

### Backend: `/api/scan/pending`

- Endpoint tetap public seperti sekarang, karena hanya memberi angka agregat.
- Angka scan pending dan `snapshot.latest` bersifat global, tidak difilter `line`. `getDashboard(line)` tetap line-scoped untuk KPI produksi yang sudah ada. Ini keputusan builder karena kebutuhan user adalah monitoring produksi, bukan monitoring satu line.
- Hitungan authoritative:
  - `assy`: `ProductionRequest` dengan `type: 'Assy'` dan `status: 'pending'`.
  - `subAssy`: `QueueItem` dengan `type: 'Sub_Assy'`, `status` `waiting` atau `running`, dan `kanban` bukan prefix `AUTO-`. Ini menghitung item antrean utama dari scan Sub Assy, bukan BOM otomatis.
  - `supplier`: `MaterialRequest` dengan `kind: 'receiving'`, `destination: 'Supplier'`, `status: 'waiting'`.
- Helper `getScanPending()` dipakai oleh route dan snapshot SSE. Satu definisi aturan status.

### Backend: SSE

- Route baru `GET /api/scan/events` hanya untuk user login dengan JWT. Ini bukan endpoint scan dan tidak menerima pairing code.
- Transport: `text/event-stream` lewat `fetch` stream di frontend, supaya header `Authorization` tetap bisa dipakai. Tidak memakai `EventSource` karena tidak bisa mengirim header Bearer.
- Event bus sederhana memakai `EventEmitter` bawaan Node. Tidak ada dependency baru.
- Saat koneksi dibuka, kirim `event: snapshot` dengan:
  - `pending` dari `getScanPending()`.
  - `latest`: part terbaru dari tiga tabel request, tanpa pairing code.
- Setelah commit scan sukses, kirim `event: scan` dengan payload minimal:
  - `destination`
  - `partNumber`
  - `requestCode`
  - `source`
  - `at`
- Tidak mengirim `pairingCode`, `idempotencyKey`, token, atau seluruh isi antrean.
- Tidak mengirim event untuk scan ditolak, duplikat 409, atau replay idempoten yang tidak membuat baris baru.
- `snapshot` bersifat authoritative dan mengganti state dashboard, bukan ditambahkan ke daftar. `event scan` adalah pemberitahuan kecil, bukan sumber data historis.
- Client menyimpan `requestCode` yang sudah dipakai dan mengabaikan event dengan kode sama. Snapshot mengganti state sehingga tidak ada penggandaan setelah reconnect.
- Jika koneksi terputus, client reconnect dan memakai `snapshot` terbaru. Event yang terlewat tidak di-replay satu per satu; snapshot mencakup kondisi akhir yang benar.
- Heartbeat interval menjaga koneksi tetap hidup. Client reconnect otomatis dan langsung memakai `snapshot`.
- Jika stream balas `401`, client memanggil `clearToken()`, dispatch `wpc:unauthorized`, dan berhenti reconnect sampai user login lagi. Ini memakai pola `api.ts` dan `AuthContext` yang ada.
- Event bus hanya untuk satu proses backend. Jika backend kelak dijalankan multi-instance, perlu bus eksternal; itu di luar desain ini.

### Frontend: Dashboard

- `DashboardPage` membuka stream `/api/scan/events` dengan `fetch` + header Bearer dari `getToken()`.
- State baru:
  - `pending` dari `getScanPending()`.
  - `latestScan` dari `event scan` atau `snapshot.latest`.
- UI menampilkan tiga angka antrean (`Assy`, `Sub Assy`, `Supplier`) dan satu baris part terbaru di area queue dashboard.
- Saat `event: scan` diterima:
  - perbarui `latestScan` dari payload;
  - panggil `getScanPending()` untuk angka terbaru;
  - tidak membuka halaman antrean dan tidak menunggu refresh manual.
- Saat stream putus dan tersambung lagi:
  - terapkan `snapshot.pending` dan `snapshot.latest` sebelum event berikutnya;
  - ini memulihkan tampilan walau client melewatkan event saat offline.
- Dashboard tetap memakai `getDashboard(line)` untuk KPI produksi yang sudah ada.

### Frontend: simulator HP

- Route tersembunyi `/tools/scanner-simulator`, tidak masuk `navigation.ts`, sidebar, module tabs, atau menu utama.
- Halaman berada di luar `RequireAuth`, karena mensimulasikan device scan. Tidak menyimpan pairingcode di localStorage.
- Input:
  - pairing code Scanner yang sudah terdaftar;
  - kode QR manual;
  - tombol kamera opsional memakai `BarcodeDetector` native jika tersedia. Jika tidak tersedia, tombol disembunyikan dan pesan fallback muncul.
- Pengiriman:
  - `POST /api/scan` ke `VITE_API_URL` dengan `{ pairingCode, code, source: 'wireless' }`, tanpa JWT.
  - Tidak ada prefix `SCN-...|` yang disisipkan otomatis. Pairing dikirim sebagai field credential.
- Tampilkan status sukses/gagal, `destination`, `request.code`, dan pesan error backend yang tidak membocorkan credential.
- Proteksi:
  - `busyRef`;
  - `createScanDedupe()` dengan window `3000 ms` untuk kode yang sama;
  - backend idempotensi tetap berlaku;
  - kamera yang membaca QR berulang tidak mengirim lebih dari satu request dalam window.
- Simulator tidak mengenal HP, tidak memakai Code to PC, dan tidak menambah fitur operasional permanen.

### Konfigurasi jaringan

- `backend/src/server.ts` membaca `HOST`, default `127.0.0.1`. Untuk trial LAN, set `HOST=0.0.0.0`.
- `CORS_ORIGIN` tetap allowlist eksplisit, comma-separated. Contoh trial: `http://192.168.1.10:5173,http://localhost:5173`.
- Tidak memakai wildcard `*`.
- Frontend dibuka di HP memakai `VITE_API_URL=http://<IP-PC-LAN>:4000/api`.
- Vite dev server di PC dijalankan dengan `--host 0.0.0.0` saat uji HP.
- Tidak ada port forwarding, tunnel, atau exposure internet publik.

## Threat model singkat

| Aset | Ancaman | Mitigasi |
|---|---|---|
| Pairing code | Dicuri dari log, URL, UI, atau memory | Tidak di-URL, tidak di-log, error generik, mask di UI, kunci rate-limit di-hash |
| Endpoint scan | Kredensial device dipakai untuk endpoint lain | Principal device hanya dibuat di `/api/scan`; endpoint lain tetap butuh JWT |
| Antrean | Flood scan dari satu scanner | `scanLimiter` per IP + hash credential, `busyRef`, dedupe frontend, idempotensi backend |
| Antrean | Replay scan Supplier | Kunci idempotensi berbasis device + kode + bucket waktu; P2002 fallback |
| Antrean | Event SSE sebelum commit | Publish dipanggil setelah helper DB selesai dan transaksi ter-commit |
| Dashboard | Event terlewat saat koneksi putus | Snapshot pada setiap reconnect |
| Dashboard | Data bocor lewat SSE | SSE butuh JWT user; payload minimal; tanpa pairing code |
| Jaringan | Akses dari luar LAN | `HOST` default loopback, opt-in `0.0.0.0`, CORS allowlist eksplisit, tanpa port forwarding |
| Audit | Identitas operator dipalsukan | Device scan memakai `scannerDeviceId` dan `source`; user scan memakai `userId` |

## Pengujian yang diwajibkan

- Backend unit: normalisasi pairing, principal device, `authorizeScanAccess`, `getScanPending`, payload SSE, dan kunci rate-limit tanpa credential mentah.
- Backend source/behavior: pairing validation sebelum `lastSeen`, publish setelah commit, tidak ada event untuk duplicate/replay.
- Frontend unit: parsing stream SSE, reconnect snapshot, dedupe simulator, dan UI dashboard tanpa menu baru.
- Full suite backend dan frontend, typecheck, build.
- Smoke API lokal: wireless scan sukses, pairing salah, device offline, device tidak terdaftar, QR invalid, duplicate, dan SSE event + snapshot.
- Smoke “browser WPC tertutup”: kirim scan dari simulasi HTTP device, lalu buka dashboard di client lain dan pastikan snapshot/event muncul.
- Tidak mengklaim uji HP fisik atau QR camera fisik.

## Yang diserahkan ke builder

- Struktur file dan urutan task ada di rencana implementasi.
- Pilihan nama helper, fungsi, dan komponen mengikuti pola file yang ada.
- Detail query Prisma untuk `latest` dan `pending` mengikuti schema yang sudah dibaca.
- Builder tidak mengubah aturan produksi, Master Part, Master Kanban, atau stok.
