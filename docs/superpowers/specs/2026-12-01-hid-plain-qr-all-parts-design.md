# HID QR Polos → Antrian Semua Part

## Intent

Scanner yang terdaftar di Device Management harus bisa memindai QR yang dicetak aplikasi tanpa login per scan, tanpa prefix `SCN-`, dan tanpa kolom input. Hasil scan langsung menjadi satu `QueueItem`.

Root cause yang sudah terbukti: `frontend/src/lib/scannerHid.ts` hanya menerima buffer yang diawali `SCN-`. QR produksi berawalan `{`, jadi dibuang di browser. Tidak ada `POST /api/scan`, tidak ada pesan, tidak ada antrian.

## Goals

- HID receiver menerima payload JSON produksi yang diawali `{` dan diakhiri `}`.
- Request dikirim dengan penanda `source: 'hid'`.
- Backend menerima scan HID dari sesi aplikasi yang sudah login, tanpa `pairingCode`.
- Audit mencatat `source=hid`; tidak mengklaim nama scanner fisik.
- Semua jenis part yang ada di QR (`Assy`, `Sub_Assy`, `Press_Part`, `Child_Part`, `Bolt`, `Nut`) membuat tepat satu `QueueItem`.
- Dedup `kanbanId`, transaksi atomik, dan publish SSE setelah commit tetap berlaku.

## Non-goals

- Tidak mengenali scanner fisik secara individual. Browser melihat beberapa scanner HID sebagai satu keyboard; tidak ada data hardware yang bisa dipakai.
- Tidak membangun bridge/native service per scanner.
- Tidak mengubah alur supplier manual.
- Tidak menambah klaim terhadap scanner atau kamera fisik.

## Constraints

- Satu PC menjalankan satu aplikasi; beberapa scanner HID bisa aktif bersamaan.
- Aplikasi tetap memakai sesi login browser. Operator scanner tidak login per scan.
- Endpoint `/api/scan` tetap dibatasi rate limit.
- QR lama tanpa `kanbanId` dan QR `preview` tetap ditolak dengan pesan yang sama.
- Tidak ada perubahan ke BOM explode. Scan collect tetap satu kartu → satu `QueueItem`.

## Approaches

1. **QR polos + audit HID (dipilih).** Frontend menerima JSON QR. Backend memakai principal sesi dengan `source=hid` dan tanpa `scannerDeviceId`. Paling sederhana dan sesuai permintaan. Konsekuensi: audit tidak menyebut scanner fisik.
2. **Prefix `SCN-` wajib.** Audit per scanner tepat, tetapi QR polos tetap dibuang. Ini kondisi yang sedang gagal.
3. **Bridge per scanner.** Audit per scanner tepat tanpa prefix, tetapi butuh aplikasi pendamping baru. Terlalu besar untuk perbaikan ini.

## Design

### Frontend

- `createHidScanner` menerima kandidat yang diawali `{` selain `SCN-`. Kandidat tetap harus selesai dengan `Enter` dalam jendela kecepatan scan yang sudah ada.
- `useGlobalScanReceiver` mengirim `{ code: raw, source: 'hid' }` lewat `scanKanban`.
- `inventoryApi.scanKanban` menerima `source?: 'hid'`.
- Pesan sukses memakai label "Antrian Produksi" untuk jenis part di luar Assy/Sub Assy.

### Backend

- `scanSchema` menerima `source: 'hid'`.
- `authenticateScan`:
  - Jika `source=hid` dan ada Authorization token yang valid, pakai principal user dengan source `hid` tanpa pairing code.
  - Jika tidak ada token, tolak seperti sebelumnya: pairing code wajib.
  - Prefix `SCN-` lama tetap didukung.
- `processScanRequest` tidak lagi menganggap pairing code wajib untuk `source=hid` yang sudah diautentikasi.
- `kanbanBarcodeSchema.partType` diperluas ke semua `PartCategory`.
- Validasi master part menerima semua tipe yang sama.
- Semua tipe produksi memakai jalur collect: satu `kanbanId` → satu `QueueItem` dengan tipe dari QR.
- `resolveCollectTargetShift` dipakai untuk semua tipe produksi.
- `CollectPlan` counters tetap mengikuti partNumber/line/shift hasil resolver; tipe tidak mengubah kunci plan.
- SSE destination untuk tipe di luar Assy/Sub Assy menjadi `part`.

### Schema

- `QueueType` diperluas menjadi `Assy`, `Sub_Assy`, `Press_Part`, `Child_Part`, `Bolt`, `Nut`.
- `CompletedBox.type` dan `ProductionShiftRecord.type` mengikuti enum yang sama.
- Migrasi hanya menambah nilai enum; data lama tidak berubah.

### Verification

- Test frontend: JSON QR cepat + Enter menghasilkan satu scan; ketikan biasa tidak menghasilkan scan.
- Test backend: QR polos dengan `source=hid` dan token valid membuat satu `QueueItem` untuk tiap tipe part.
- Test backend: QR polos tanpa token tetap 403.
- Test backend: scan ulang `kanbanId` sama tetap 409 tanpa side effect.
- Test backend: QR lama tanpa `kanbanId` dan `preview` tetap 422.
- Jalankan targeted tests, typecheck, build. Commit per task tanpa push.

## Risks

- Browser tidak bisa membedakan scanner fisik. Audit HID adalah batas yang disengaja.
- Perluasan enum menyentuh schema dan migrate; rollback perlu migration down yang aman.
- QR dengan tipe baru hanya bisa dicetak setelah queue item tipe itu ada. Scan tidak menciptakan master part baru.
