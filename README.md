# Fodo Touch — Fase 13 (+ Fase 12, 11, 10, 9, 8, Pen, 7)

## Menjalankan
ES Modules tidak bisa dibuka lewat `file://`, jadi gunakan server lokal:

    cd fodo-touch
    python3 -m http.server 8000     # lalu buka http://localhost:8000

Alternatif tanpa server: buka `fodo-touch-satu-file.html` (hasil gabungan, jangan diedit langsung).

## Arsitektur
input → alat/panel → `store.js` (model dokumen) → event → canvas + panel

| File | Tanggung jawab |
|---|---|
| app.js | beranda, navigasi, file picker, drag & drop, pengaturan |
| editor.js | merangkai editor, toolbar, pintasan |
| store.js, history.js | state dokumen, undo/redo (50 langkah) |
| layers.js | model pohon layer dan grup (fungsi murni) |
| render.js | menggambar pohon layer (termasuk grup) |
| merge.js | gabung ke bawah, gabung grup, gabung terlihat |
| canvas.js | komposit, zoom, pan, grid |
| tools.js, tools/ | registry alat; satu file per alat (dipecah di Fase 3 agar tools.js tidak membengkak) |
| gestures.js | mouse, sentuh, stylus, pinch |
| paint.js | piksel layer: bitmap dasar + goresan, cache |
| selection.js, operations.js | seleksi (bentuk dan mask), crop, rasterisasi |
| mask.js | layer mask |
| flood.js, heal.js, sample.js | Magic Wand, Healing, salinan piksel untuk dibaca alat |
| shapes.js, perspective.js | teks, shape, perspective |
| transform.js | matematika posisi, skala, rotasi, skew |
| import.js | dekode gambar dan batas ukuran |
| panels/, adjustments.js, ui.js | panel, dialog, toast, tab |
| storage.js | preferensi (localStorage) dan proyek (IndexedDB) |
| serialize.js, projects.js | dokumen <-> blob; simpan, buka, hapus |
| process.js, adjustments.js | adjustments dan filter non-destruktif, panel Adjust |
| effects.js | definisi efek layer (digambar di render.js) |
| docops.js | ubah ukuran, putar, balik seluruh dokumen |
| draft.js, backup.js | draf otomatis, file cadangan proyek |
| export.js, download.js | ekspor PNG/JPG/WebP dan penyerahan file |
| layercolor.js, colorbar.js | (F13) warna per layer: slot warna sesuai tipe layer, palet toolbar, sinkron dengan Properti |
| perf.js, source.js, memory.js | (F13) Mode Performa, gambar kerja vs asli, pelepasan bitmap |
| import-dialog.js, export-hires.js | (F13) dialog impor gambar besar; ekspor resolusi tinggi dari berkas asli (per pita) |
| storage-ui.js, platform/ | (F13) Kelola penyimpanan, lokasi ekspor; adapter Web dan Android |
| android-native/, tools/ | (F13) kerangka plugin Android (belum diuji) dan skrip build satu-file |

## Sudah berfungsi
Beranda, preset, buka/tambah gambar, drag & drop, layer (baru, hapus, duplikat, nama, urutan,
sembunyi, kunci, opacity, blending), Move, Hand, Zoom, Eyedropper, posisi/skala/rotasi/balik,
undo/redo/riwayat, grid, pinch zoom, pengaturan.
Fase 2: gabung ke bawah, gabung grup, gabung semua yang terlihat, grup (satu tingkat),
Move yang mengabaikan area transparan, batas memori riwayat.

Fase 3: Brush, Eraser, Gradient, Seleksi (kotak/elips), Crop, Teks, Shape, handle skala/rotasi,
skew, perspective, rasterisasi.

Fase 5: simpan/buka proyek, Proyek Terakhir, ekspor PNG, JPG, WebP.

## Proyek & ekspor
- Simpan manual (tombol atau Ctrl+S). Belum ada simpan otomatis. Titik pada tombol = belum tersimpan.
- Riwayat Undo tidak ikut disimpan; goresan kuas dilebur ke gambar layer.
- Proyek hanya ada di browser dan alamat tempat disimpan (localhost, file, dan halaman terbitan terpisah).
- Ekspor maksimal sekitar 16 megapiksel. Hasilnya tidak membawa metadata (EXIF) foto asli.

## Perilaku alat
- Brush/Eraser/Gradient bekerja pada layer Gambar atau Kosong. Teks, Shape, dan Warna harus dirasterisasi dulu.
- Crop tidak membuang piksel layer di luar area; ukuran dokumen yang berubah.
- Perspective hanya untuk layer Gambar; pratinjau adalah perkiraan, Terapkan menghitung ulang per piksel.
- Handle skala/rotasi untuk satu layer; grup hanya bisa digeser.
- Bentuk huruf mengikuti font perangkat.

## Perilaku gabung & grup
- Hasil gabungan dirender pada resolusi dokumen; layer yang diperkecil kehilangan detail aslinya.
- Gabung dua layer dengan blending mode bisa sedikit mengubah tampilan (aplikasi memberi peringatan).
- Layer tersembunyi tidak dibuang saat digabung.
- Grup belum bisa bersarang. Layer dimasukkan/dikeluarkan dengan tombol Naikkan/Turunkan.

Fase 6: Lasso (bebas/poligon), Magic Wand, seleksi Tambah/Kurangi/Iris + feather, Clone Stamp,
Healing, layer mask, clipping mask, 17 blending mode, pratinjau beresolusi sesuai zoom.

## Perilaku fitur Fase 6
- Clone Stamp: ketuk "Atur sumber" (atau Alt+klik), ketuk sumbernya, lalu sapukan di tujuan.
- Healing: untuk noda kecil; sapuan harus sedikit lebih besar dari noda. Bukan penghapus objek berbasis AI.
  Area maksimal sekitar 900 px dokumen per sapuan.
- Layer mask: Penghapus menyembunyikan, Kuas menampilkan. Piksel asli tidak diubah sampai "Terapkan".
  Resolusi mask maksimal 2048 px sisi terpanjang. Mask belum tersedia untuk grup.
- Alat lain (Gradient, Isi warna) tetap mengenai piksel layer, bukan mask.
- Feather bergantung pada dukungan filter canvas di browser; bila tidak ada, slidernya disembunyikan.

Fase 7: 19 adjustments (Reset, Terapkan, lihat asli), 8 filter dengan kekuatan, efek layer
(bayangan, pendar, garis tepi, lapisan warna), ukuran gambar/kanvas, putar dan balik dokumen,
draf otomatis, file cadangan proyek (.fodo.json).

## Perilaku fitur Fase 7
- Adjustments dan filter hanya untuk layer Gambar; piksel asli tidak diubah sampai "Terapkan".
- Pratinjau diolah pada resolusi sesuai zoom; ekspor selalu resolusi penuh. Sharpness paling akurat dilihat di 1:1.
- Goresan pada layer yang disesuaikan ikut disesuaikan.
- Efek layer tidak tersedia untuk grup.
- Draf otomatis dicatat sekitar 2,5 detik setelah perubahan, maksimal 3 draf, dan tidak menimpa proyek tersimpan.
  Menutup tab dalam jeda itu bisa kehilangan perubahan terakhir.
- Blur dan Sharpness memerlukan filter canvas; bila browser tidak mendukung, slidernya disembunyikan.

## Belum (sebagian sudah dikerjakan di Fase 13 — lihat bagian Fase 13)
Autosave langsung ke proyek tersimpan, pasang sebagai aplikasi (PWA/offline), curves dan levels,
layer penyesuaian terpisah, grup bersarang.

## Catatan
Goresan disimpan sebagai potongan kecil (paint.js) sehingga Undo tidak menyalin foto utuh.
Baca piksel asli lewat pixels(layer); hasil olahan lewat adjustedSource(layer).

## Alat Pen (P)
Ketuk = titik sudut; ketuk lalu seret = titik halus dengan handle; ketuk titik awal = tutup path;
ketuk garis = sisipkan titik; seret titik/handle = ubah bentuk. Hasilnya layer Shape (isi/garis);
untuk mengedit lagi pilih layernya, buka Pen, tekan "Edit path aktif". "Jadi seleksi" mengubah path menjadi seleksi.
Path yang belum diselesaikan tidak masuk riwayat Undo (gunakan "Hapus titik").

## Fase 8
**Ekspor tambahan** (dialog Ekspor, ikon unggah):
- **PDF**: satu halaman berisi gambar JPEG hasil render (latar putih/warna pilihan, tanpa transparansi). Ukuran halaman = piksel × 0,75 pt. Modul `js/export-pdf.js`.
- **SVG**: shape, path, garis, teks, warna rata, dan gambar tetap elemen SVG; opacity dan blend lewat CSS. Layer dengan mask, efek, penyesuaian/filter, atau clipping menjadi gambar PNG di dalam SVG. Teks memakai font generik sehingga tampilannya bisa sedikit berbeda di perangkat lain. Modul `js/export-svg.js`.
- **PSD**: berlapis (RGB 8-bit, tanpa kompresi). Nama, urutan, grup, opacity, blend, tampil/sembunyi, dan clipping dipertahankan. Teks/shape/mask/efek/penyesuaian "dipanggang" menjadi piksel (tidak bisa diedit lagi di Photoshop); layer dipotong pada batas kanvas; ukuran selalu sama dengan kanvas. Dibaca benar oleh psd-tools; belum diuji di Photoshop asli. Modul `js/export-psd.js`.

**Alat Move**:
- Chip **Auto pilih** (tersimpan): ON = ketuk layer mana pun memilihnya (layer aktif tetap diutamakan bila ada di bawah jari); OFF = hanya layer terpilih yang bergeser, di mana pun diseret.
- Ketuk/seret **di luar kanvas** = layer dilepas dari pilihan dan layar digeser (mode tangan). Tanpa layer terpilih, atau jari jatuh di area tanpa layer, seret juga menggeser layar. Geser layar bukan langkah Undo.

Belum ada: Content-Aware Fill dan hapus latar otomatis (lihat laporan kelayakan).

## Fase 9
- **Tema**: palet #35B9FF #315BFF #6747F5 #A64DFF. Aksen/garis seleksi = #35B9FF; tombol aktif dan tombol utama memakai gradasi #315BFF → #6747F5 → #A64DFF; latar biru-malam. Warna kuas bawaan (#ff6b4a) sengaja tidak diubah karena itu warna gambar, bukan tema.
- **Hapus Latar (K)** `js/bgremove.js`, `js/tools/bgremove.js`: kunci warna klasik. "Otomatis" memakai warna paling umum di tepi gambar; ketuk gambar untuk memilih warna latar sendiri. Slider Toleransi, Lembut, Kikis, Haluskan; chip "Dari tepi" (aktif: hanya latar yang tersambung ke tepi; mati: semua warna serupa). Pratinjau = warna ungu di atas bagian yang akan disembunyikan; "Terapkan" membuat layer mask (non-destruktif, Undo). **Batas**: hanya cocok untuk latar polos/hampir polos; rambut, bulu, bayangan, dan objek berwarna mirip latar tidak akan rapi. Bukan hapus latar berbasis AI.
- **Isi Otomatis (F)** `js/fill.js`, `js/tools/fill.js`: buat seleksi, lalu "Isi sekarang". Inpainting patch-based (PatchMatch) dari tekstur sekitar seleksi, dengan progres dan tombol Batal. Mengubah piksel layer Gambar (Undo tersedia). **Batas**: perkiraan, bukan Content-Aware Fill Photoshop; bagus untuk tekstur berulang (rumput, langit, dinding, pasir), kurang andal untuk objek/struktur kompleks dan area sangat besar (hasil diproses pada resolusi lebih rendah lalu diperbesar, bisa tampak lembut).

## Fase 10
- **Pemilih warna** (`js/colorpicker.js`, `js/color.js`): menggantikan pemilih bawaan browser di semua input warna. Roda warna (cincin hue + kotak saturasi/kecerahan), slider + kolom angka untuk **RGB**, **CMYK**, **HSB**, kode **HEX**, warna terbaru. Ukuran menyesuaikan layar (panel mengambang di desktop, lembar bawah di ponsel, dua kolom di layar landscape pendek). CMYK memakai konversi sederhana tanpa profil ICC, jadi hasil cetak bisa berbeda.
- **Perbaikan "file tidak muncul"** (`js/storage.js`, `js/app.js`): koneksi IndexedDB kini punya batas waktu, percobaan ulang, reset saat ditutup browser, dan daftar proyek dimuat ulang saat tab kembali aktif. Bila tetap gagal, muncul pesan dan tombol "Coba lagi" (bukan daftar kosong).
- **Tempel otomatis (snap)** pada alat Pindah: tepi/tengah layer menempel ke kiri, tengah, kanan, atas, bawah kanvas (termasuk empat pojok). Tombol di bilah zoom, juga di Pengaturan, tersimpan. Tahan Alt untuk melewati sementara. Hanya berlaku saat menggeser (belum untuk skala/rotasi).
- Logo baru: sumber memakai `assets/icons/logo.svg`; build satu-file memakai render PNG yang di-inline.

## Fase 11
- **Pen: undo/redo per titik** (`tools/pen.js`, `editor.js`): selama path belum "Selesai", tombol Undo/Redo dan Ctrl+Z / Ctrl+Shift+Z memakai riwayat path sendiri: satu langkah = satu titik (titik halus beserta handle-nya = satu langkah), menggeser titik/handle, menyisipkan titik, hapus titik, tutup/buka path. Undo menghapus titik terakhir, Redo memunculkannya lagi. Bila riwayat path habis (atau setelah "Selesai"), Undo kembali memakai riwayat dokumen.
- **Buka PSD** (`psd.js` pembaca tanpa library, `import-psd.js`): tiap layer PSD menjadi layer Gambar yang bisa diedit; grup, opacity, mode blend, visibilitas, clipping, dan layer mask dipertahankan; nama Unicode terbaca. Mendukung RGB dan Grayscale 8/16 bit, kompresi RAW/RLE/ZIP. Batasan: teks, smart object, shape vektor jadi piksel (tidak bisa diedit sebagai teks/vektor); efek layer dan layer penyesuaian tidak ikut; grup bersarang diratakan menjadi satu tingkat; CMYK/Lab/Indexed, 32 bit, dan PSB belum didukung (ada pesan yang jelas); mode blend yang tidak ada di Fodo Touch jadi Normal. Hanya via "Buka Gambar" (bukan "Tambah gambar").
- **Buka PDF** (`import-pdf.js`): memilih halaman dan resolusi (72/150/300 dpi), kanvas seukuran halaman, hasil satu layer gambar berlatar putih. Rendering memakai **pdf.js (Mozilla, Apache-2.0)** di folder `vendor/` — satu-satunya pustaka pihak ketiga, hanya dimuat saat PDF dibuka (di versi satu-file sudah tertanam). Lisensi: `vendor/LICENSE-pdfjs.txt`. "Tambah gambar" dengan PDF menambah halaman sebagai layer.

### Fase 11 — perbaikan Pen (13 Des)
- Path Pen kini **otomatis menjadi layer Shape** begitu titik ke-2 ditambahkan (satu langkah Undo "Path"). Menambah/menggeser/menghapus titik, menutup path, Isi/Garis/Tebal, dan mengganti warna utama langsung memperbarui layer yang sama (tanpa menambah langkah Undo baru).
- Berpindah alat tanpa menekan "Selesai" tidak lagi membuang path: layer tetap ada, terlihat, dan bisa diedit lagi lewat Pen > "Edit path aktif".
- "Hapus path" menghapus layer path yang baru dibuat (bisa di-Undo); "Keluar edit" melepas path yang diedit. Undo dari 2 titik ke 1 titik menghapus layer sementara; Redo membuatnya lagi. Path dengan hanya 1 titik tidak menjadi layer dan hilang bila alat diganti.

## Fase 12
- **Path + Move tool**: menskala path dengan Move tool kini benar-benar membesar/mengecil titik-titiknya (sebelumnya hanya kotak pilihan yang berubah). Tebal garis tetap, dan path tetap bisa diedit titiknya lewat Pen > "Edit path aktif". Menggeser path juga mempertahankan mode path.
- **Font dari perangkat** (`fonts.js`, `fontdialog.js`): alat Teks punya pilihan font dan tombol "Tambah font…" (juga di panel Properti). Pilih file TTF/OTF/WOFF/WOFF2 (beberapa sekaligus) atau satu folder (Chrome/Edge desktop). Font disimpan di IndexedDB browser, muncul di pilihan font, bisa dihapus. Font hanya ada di browser tempat ditambahkan; di perangkat lain teks memakai font cadangan. Ekspor SVG tidak menyematkan font.
- **Kredit**: bagian "Tentang pembuat" di beranda dan di Pengaturan, dengan tombol ke Instagram @fdxyttza dan TikTok @fadlansh4.

## Fase 13

### Penyimpanan internal
- Proyek disimpan lokal di IndexedDB (`projects` + `data`), lengkap dengan struktur layer (posisi, ukuran, opacity, blend, visibilitas, teks, shape, pen/path, goresan). Skema proyek = 13; proyek Fase 12 tetap terbuka dan ditulis ulang ke format baru saat disimpan otomatis.
- **Autosave** (debounce 2 dtk, juga saat tab disembunyikan/ditutup). Dokumen baru baru disimpan setelah ada suntingan pertama, sehingga tidak ada proyek kosong. Bisa dimatikan di Pengaturan (draf pemulihan tetap berjalan). Peringatan `beforeunload` hanya muncul selama ada perubahan yang belum tersimpan.
- **Kelola penyimpanan** (tombol di Proyek Terakhir dan di Pengaturan): daftar proyek dengan ukuran dan waktu ubah, buka, ganti nama, hapus (dengan konfirmasi), proyek baru tanpa menimpa yang lain, perkiraan kuota browser.
- **Lokasi ekspor**: Web — folder pilihan lewat File System Access API bila didukung (diingat; diminta ulang bila tidak bisa diakses), selain itu unduhan browser biasa. Android (Capacitor) — `Download/Fodo Touch` via MediaStore atau folder SAF; kerangka ada di `android-native/` dan **belum diuji di perangkat**. Tidak memakai `MANAGE_EXTERNAL_STORAGE`.

### Warna layer terpadu
Palet di toolbar mengikuti layer aktif: Shape/Path → Isi + Garis (bisa "Tanpa warna", tidak boleh keduanya kosong), Teks → warna teks, layer warna rata → Warna. Pratinjau langsung, satu langkah Undo per perubahan, batal tidak meninggalkan riwayat, Properti ikut sinkron (satu jalur kode `bindLayerColor`), tidak memengaruhi layer lain. Memakai color picker yang sudah ada (HEX/RGB). Warna utama global (kuas, dll.) hanya tampil untuk alat yang memerlukannya.

### Optimasi gambar & performa
- Impor gambar besar: dekode langsung ke ukuran kerja (Otomatis/2048/3072/4096 sisi terpanjang); dialog hanya muncul untuk gambar besar ("jangan tanya lagi" tersedia). Berkas asli disimpan terkait layer (non-destruktif); operasi yang mengganti bitmap kerja otomatis memutus tautan ke asli.
- **Mode Performa** (Pengaturan): Otomatis / Performa / Seimbang / Kualitas. Memengaruhi resolusi kerja, kualitas saat interaksi, cache layer di bawah layer aktif, dan anggaran memori Undo. Tidak pernah mengubah berkas asli.
- **Ekspor** PNG/JPG/WebP/PDF dirender dari berkas asli (pita bila besar). Batas: sisi terpanjang 12000 px dan sekitar 35 megapiksel (menyesuaikan perangkat); di atas itu opsi "Maksimum perangkat" dipakai. **SVG dan PSD memakai resolusi kerja** (tertulis di dialog ekspor).
- Bitmap yang tak terjangkau lagi (riwayat Undo terbuang, dokumen diganti) dilepas dengan `ImageBitmap.close()`.

### Pengujian (Playwright + Chromium, desktop)
Skrip ada di `tests/` pada paket serah-terima. Hasil dan batasan ada pada Laporan Penyelesaian Fase 13. Belum diuji: perangkat Android nyata, WebView Capacitor, Safari/iOS, SAF/MediaStore asli.

### Build satu file
    npm i -D esbuild && node tools/build-single.mjs     # menghasilkan fodo-touch-satu-file.html
