# Fodo Touch 1.5.0
Versi: 1.5.0 (js/version.js). versionCode: repo tidak memuat proyek Gradle; set di android/app/build.gradle = versionCode sebelumnya + 1, versionName "1.5.0". APK belum di-build.
## Berkas
Baru: js/fdo.js, js/smart.js, js/version.js, vendor/ag-psd.js (MIT). Berubah: js/app.js, js/serialize.js, js/export-psd.js, js/export.js, js/panels/layers.js, index.html, fodo-touch-satu-file.html.
## .fdo (formatVersion 1)
ZIP tanpa kompresi: project.json (manifest + state), preview.png, thumbnail.webp, assets/N.ext. CRC32 per entri dicek saat dibuka; versi lebih baru ditolak; migrasi lewat MIGRATE di js/fdo.js. File dibuat utuh di memori sebelum diunduh.
## Smart Object
Layer gambar + PNG tertanam. PSD ditulis ag-psd (placedLayer + linkedFiles) hanya bila ada Smart Object; selain itu eksporter lama.
## Keterbatasan
- Kompatibilitas Adobe Photoshop BELUM TERVERIFIKASI (hanya dibaca ulang dengan ag-psd).
- Smart Object dengan goresan, mask, efek, penyesuaian, atau piksel yang diubah: ekspor PSD ditolak, tidak dirasterisasi diam-diam.
- Membuka PSD di Fodo Touch belum memulihkan Smart Object; gunakan .fdo.
- Sumber non-PNG (termasuk JPG) dikonversi ke PNG; SVG sudah raster sejak impor.
- Teks/shape di PSD tetap raster. Riwayat Undo dan font kustom tidak disimpan di .fdo.

## Perbaikan 1.5.0
- Save tetap memakai penyimpanan internal seperti semula. .fdo hanya lewat Export → Format → FDO (tiap ekspor membuat file baru).
- Satu tombol "Buka Gambar/Project". Buka Cadangan dan pembuatan cadangan .fodo.json dihapus; file .fodo.json lama tidak bisa dibuka lagi.
- "Proyek" menjadi "Project"; grid Project Terakhir responsif (css/home.css).
- Berubah: js/app.js, js/projects.js, js/editor.js, js/panels/properties.js, index.html, css/home.css, teks di js/*.js, fodo-touch-satu-file.html.
