# Scanner HID Intake dan Diagnostik (2026-12-03)

## Hasil audit
- Backend tidak pernah menerima scan dari scanner `HP` (`SCN-5D334485`). Bukti DB:
  `Device.updatedAt == Device.createdAt == lastSeen == 2026-12-03T02:44:30.02Z`,
  `KanbanScanEvent = 0`, `QueueItem = 0`. `lastSeen` diisi juga saat status device
  diubah menjadi online di `backend/src/routes/users.ts:435`, jadi bukan bukti scan.
- Karena `/api/scan`, pairing, dan routing sudah terbukti pada verifikasi sebelumnya,
  satu-satunya gerbang yang gagal adalah penerima keyboard di browser
  (`frontend/src/lib/scannerHid.ts`) sebelum request dikirim.
- Penerima lama mengasumsikan scanner HID keras: jeda <= 40 ms per tombol, hanya
  `Enter` sebagai terminator, dan setiap keydown non-karakter membatalkan buffer.
  Emulasi keyboard Android (Code To PC) mengetik lebih lambat, menekan `Shift`
  untuk huruf besar dan `|`, dan dapat memakai `Tab` sebagai suffix.

## Perubahan
- `scannerHid.ts`
  - Prefix pairing `SCN-...` memakai batas jeda 300 ms; Part Number polos tetap 40 ms
    agar pengetikan manusia di form tidak diambil sebagai scan.
  - Keydown `Shift` diabaikan, tidak lagi membatalkan buffer.
  - `Tab` diterima sebagai terminator hanya untuk payload berprefix pairing.
  - `onDebug` melaporkan setiap tombol, jeda, keputusan, dan alasan penolakan.
- `useGlobalScanReceiver.ts` mencatat trace tombol, kode terakhir, dan hasil API.
  Trace tidak mencatat apa pun saat fokus di input password.
- `ScannerDiagnosticsPanel.tsx` (tab Scanner, Device Management, admin):
  menampilkan kode terakhir, hasil API terakhir, dan 40 keydown terakhir beserta
  jeda dan alasan (`jeda X ms melebihi batas`, `terminator tanpa kode valid`,
  `modifier Ctrl/Alt/Meta`, dan seterusnya).
- `DevicesPage.tsx`: catatan bahwa Code To PC adalah emulasi keyboard, tab WPC
  harus fokus, akhiri dengan Enter/Tab.

## Bukti test
- `frontend`: 165/165 test pass, `tsc -b` pass, `vite build` pass.
- `backend`: 247/247 test pass (tanpa perubahan backend).
- Test baru memutar ulang payload `SCN-5D334485|75114W000P` dengan jeda 150 ms
  per karakter dan keydown `Shift` di antara karakter.

## Verifikasi manual yang masih wajib
1. Buka `http://127.0.0.1:5173/`, login admin, buka Device Management > Scanner.
2. Klik di dalam halaman (bukan Notepad), lalu scan `SCN-5D334485|75114W000P`.
3. Panel Diagnostik harus menampilkan `decision=scan`, kode terakhir, lalu hasil API.
4. Jika baris berhenti di `jeda ... melebihi batas 300 ms`, naikkan batas prefix.
5. Jika tidak ada baris sama sekali, tab WPC tidak fokus atau aplikasi memakai paste
   (`Ctrl+V`), bukan emulasi tombol.

## Batas
- Perbaikan belum diuji dengan ponsel fisik pada sesi ini.
- Add Scanner redesign, discovery, dan gateway Wi-Fi belum dikerjakan; menunggu
  bukti jalur HID di perangkat nyata.
- Port 5273 masih dipakai proses lain; frontend dijalankan di 5173 sesuai aturan WPC.
