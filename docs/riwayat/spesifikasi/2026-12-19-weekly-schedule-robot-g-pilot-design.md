# Pilot Weekly Schedule Assy — Robot G

Status: perencanaan saja. [Rencana Tahap 1–5 dan pengujian](../rencana/2026-12-19-weekly-schedule-robot-g-pilot-tahap-1-5.md) serta [rincian teknis Tahap 1](../rencana/2026-12-19-weekly-schedule-robot-g-pilot-tahap-1.md) sudah tersedia. Belum ada izin eksekusi atau perubahan aplikasi/data.

## Tujuan dan cakupan

Weekly Schedule merencanakan PN Assy terdaftar yang dipilih dalam satu rencana, lintas line dan tanpa mengikuti filter line di topbar. Robot G menjadi pilot operasional. Operator saat ini bisa berpindah line. Pilot mengatur PN, tanggal, shift, jam terencana, dan operator yang boleh mengerjakan berdasarkan User Skill; pilot tidak menetapkan jatah operator per line. Pengelompokan UI harus siap untuk 30+ line dan 300+ PN. Kapasitas operasional multi-line belum ditetapkan.

### Pendekatan yang dipertimbangkan

- **Pilot Robot G, tampilan siap banyak line — dipilih.** Gunakan hasil kalkulasi saat ini untuk menata tanggal/shift/line. Periksa kelayakan operator berdasarkan User Skill per PN. Verifikasi pengiriman ke antrean Robot G secara terpisah.
- **Langsung tetapkan kapasitas per line.** Ditunda karena operator berpindah line dan belum ada data penugasan untuk membagi jam operator.
- **Langsung rilis semua line memakai kapasitas shift bersama.** Ditunda karena jumlah operator global belum membuktikan urutan kerja, batas mesin, atau kapasitas yang tersedia di tiap line.

## Desain detail rencana

- **Qty Collect:** pertahankan data dan tampilan saat ini.
- **Ringkasan Kalkulasi:** pertahankan ringkasan dalam kartu. Hapus blok teks *Ringkasan Mingguan* dan daftar agregat PN di bawah kartu. Hapus tab Alokasi Harian; rincian tanggal tersedia di Alokasi per Shift.
- **Alokasi per Shift:** tampilkan dua kartu sejajar di desktop dan bertumpuk di layar sempit. Setiap kartu punya tab tanggal produksi sesuai hari kerja rencana, termasuk tanggal tanpa alokasi. Tanggal dipilih terpisah per shift. Tampilkan hanya grup line dengan PN yang mendapat alokasi pada shift dan tanggal terpilih. Setiap grup memuat `Part Number | Pcs | Kanban | Total jam` dan total jam line. Contoh: jika tiga dari lima PN Robot G dijadwalkan pada tanggal dan shift itu, tampilkan tiga. Pakai kuantitas/jumlah unit/jam hasil kalkulasi, bukan hitung ulang dari Master Data. Usulan untuk skala besar: pencarian line/PN dalam halaman ini, tanpa mengubah cakupan rencana. Render rincian untuk tanggal aktif saja.
- **Sumber tab tanggal:** gunakan tanggal rencana yang tersimpan agar perubahan kalender tidak menggeser Qty Collect. Jika pratinjau terbaru menandai suatu tanggal sebagai nonkerja, tab tetap ada dengan status tersebut dan tanpa alokasi. Hari yang baru dibuka di kalender tidak masuk ke rencana lama secara diam-diam. Untuk alokasi tersimpan, gunakan tanggal produksi snapshot; jangan menilai ulang histori dengan kalender sekarang.
- **Rencana yang dibuka kembali:** tampilkan snapshot tersimpan bila tersedia. Labeli hasil hitung baru sebagai pratinjau; untuk histori tanpa rincian shift, tampilkan data yang tersedia tanpa menebak pcs atau Kanban.
- **User Skill:** per PN, tampilkan semua operator aktif dengan role yang sesuai dan skill eksplisit untuk PN tersebut. Daftar ini menunjukkan kelayakan skill, tanpa mengklaim penugasan atau memproyeksikan roster shift tanggal mendatang. Jangan gunakan banyaknya operator terampil sebagai kapasitas. Validasi role, skill, dan shift produksi saat operator mengerjakan antrean pilot. Audit fallback WorkArea yang sekarang dapat memberi akses seluruh line saat akun tidak memiliki skill PN; jangan pakai fallback tersebut sebagai bukti skill untuk pekerjaan pilot.
- **Backlog:** hapus tab khusus. Pertahankan indikator `Belum teralokasi` di ringkasan hanya saat ada jumlah riil. Pembulatan box bukan alasan menghapus angka kekurangan: hari nonkerja, kapasitas tidak cukup, atau Master Data kurang masih bisa menyisakan permintaan. Jangan kirim unit tersebut ke antrean.
- **History:** pertahankan tab. Catat perubahan draft berikutnya per revisi, waktu, dan pelaku. Simpan nilai sebelum/sesudah untuk perubahan periode/PN/Qty Collect/catatan. Catat simpan/timpa alokasi, persetujuan, rilis, dan pembatalan sebagai peristiwa dengan ringkasan perubahan; jangan menambah penyimpanan seluruh snapshot per revisi jika tidak dibutuhkan. Data lama tetap menampilkan jejak yang tersedia.

## Hasil pemeriksaan warning

Pemeriksaan `READ ONLY` pada DB lokal 19 Desember 2026:

| Temuan | Artinya |
| --- | --- |
| Shift 1 aktif, 8 jam, 1 operator, lembur 150 menit | Layanan kalkulasi menandai nilai selain 200. Validasi Master Shift mengizinkan maksimal 200, sehingga 150 sah saat disimpan tetapi masih ditandai kalkulasi. Selaraskan dengan aturan operasional yang dikonfirmasi; jangan ubah 150 menjadi 200 untuk menghapus pesan. |
| Shift 2 aktif, 7 jam, 1 operator, lembur 150 menit | Tidak menghasilkan warning konfigurasi shift pada pemeriksaan ini. |
| Kalender memakai sumber `default` | Aplikasi menghitung dengan kalender bawaan; belum ada kalender resmi yang dikenali sebagai konfigurasi valid. |
| Draft terbaru `WPP-261219-3OOQ` | PN berdemand tidak ditemukan kekurangan Cycle Time atau packaging pada pemeriksaan ini. Tidak menyimpulkan kondisi rencana lain. |
| Lima PN Assy Robot G aktif, tanpa skill eksplisit dari akun operator Assy aktif | Jangan menyimpulkan siapa yang berhak dari jumlah operator shift atau akses WorkArea. Tampilkan skill yang belum diatur dan verifikasi penugasan resmi sebelum uji akses operator nyata. |
| Stage 4 lokal nonaktif | `Hitung` menampilkan pratinjau. Simpan hasil alokasi, setujui, dan kirim ke antrean belum tersedia. Ini terpisah dari pengaturan shift dan kalender. |

Usulan: pindahkan status simulasi ke dekat tombol `Hitung`. Tampilkan pesan konfigurasi spesifik dengan nilai relevan dan tautan pengaturan. Tampilkan satu alasan rilis belum tersedia, tanpa istilah internal «Stage 4» di UI operator.

## Alur antrean dan stok pilot

Rencana yang disimpan dan disetujui menjadi sumber pekerjaan Assy Robot G. Gunakan snapshot alokasi yang sudah mendukung satu item antrean per Kanban, dengan routing PN, line, proses, tanggal produksi, dan shift. Usulan pilot: Admin melakukan satu rilis eksplisit; antrean operasional menampilkan pekerjaan sesuai tanggal dan shift yang dijadwalkan. Uji juga akses cetak/selesai agar item masa depan tidak bisa dikerjakan lebih awal melalui API.

Pertahankan penambahan stok saat pencetakan Kanban hasil produksi berhasil diproses sesuai alur sekarang. Setelah cutover Robot G, scan collect Assy tetap mengurangi stok dan menyimpan jejak transaksi sekali, tetapi tidak membuat perintah produksi shift berikutnya. Pengulangan request yang sama harus memakai jejak scan walaupun tidak ada item antrean. Perlakuan ini terbatas pada cakupan pilot; Sub Assy, supplier, dan antrean historis tetap memakai perilaku masing-masing. Perpindahan sumber antrean dan perubahan scan harus dinyalakan bersama. Sebelum cutover, konfirmasi cara menangani antrean lama yang masih terbuka dan konflik dua rencana untuk PN/tanggal/shift yang sama. Jangan menghapus pekerjaan atau pergerakan stok lama.

Usulan untuk dibahas sebelum tahap antrean: rilis pilot hanya dari rencana khusus Robot G agar status rilis rencana campuran tidak ambigu. Blokir rilis rencana kedua pada PN/tanggal/shift yang sama; jangan mengganti hasil rilis lama secara otomatis. Konfirmasi cakupan scan stock-only, tindakan bila rilis belum tersedia, penyelesaian pekerjaan lewat pergantian shift, serta apakah 200 menit merupakan batas atas atau nilai wajib Shift 1. Keputusan ini tidak menghambat tahap tampilan.

## Tahapan dan bukti selesai

1. **Tampilan detail:** rapikan tab/kartu, tampilkan Shift 1/2 menurut tanggal dan line, serta tampilkan `Belum teralokasi` hanya saat perlu. Uji hitungan Robot G, hari kosong, 5/6 hari dan override kalender, filter topbar, ponsel, dan fixture 30+ line/300+ PN.
2. **Warning dan skill Robot G:** buat pesan shift, kalender, dan rilis yang spesifik. Tampilkan operator yang memenuhi User Skill per PN; uji skill tepat, role/shift salah, akun tanpa skill, dan akun nonaktif. Jangan ubah angka kalkulasi atau Master Data tanpa keputusan terpisah.
3. **History:** pakai audit yang tersedia, tambahkan jejak perubahan yang belum tercatat, lalu uji catatan revisi dan kondisi konflik edit. Validasi audit dan perubahan tersimpan bersama, tanpa duplikasi saat retry.
4. **Antrean dan scan pilot:** uji pada DB terisolasi bahwa snapshot membuat jumlah Kanban yang sama dengan rencana per tanggal/shift/line, rilis ulang tidak menggandakan pekerjaan, dan aturan tanggal/skill berlaku di server. Buktikan scan Assy Robot G mengurangi stok sekali tanpa antrean baru dan pemrosesan hasil produksi tetap menambah stok sekali.
5. **UAT dan aktivasi terpisah:** cocokkan hasil lengkap Robot G dari draft sampai antrean dan stok. Presentasikan bukti, penanganan pekerjaan lama, serta cara berhenti/pulih tanpa menghapus transaksi. Minta keputusan aktivasi sebelum mengubah pengaturan live. Evaluasi kapasitas dan perluasan ke line lain setelah pilot.

Perbarui `PROGRESS.md` dan `NEXT-STEP.md` pada akhir tiap tahap dengan hasil tes, kekurangan yang ditemukan, serta langkah berikutnya.
