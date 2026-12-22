# Phase 14
## Berubah
js/app.js (preset), js/editor.js (hook impor), js/formats.js (baru), js/tools/move.js (snapping), index.html (accept), fodo-touch-satu-file.html (build ulang), vendor/utif.js + LICENSE-utif2-pako.txt (baru)
## Library
utif2 (MIT), pako (MIT AND Zlib): hanya untuk TIFF.
## Impor
Format dikenali dari isi file, lalu diubah ke PNG/PDF/PSD sebelum masuk alur lama. SVG dirasterisasi (sisi panjang 2048–4096 px).
## Snapping
Target: tepi/tengah kanvas dan layer lain. Resize sisi/pojok proporsional mencari rasio skala dari anchor; pojok Bebas menempel per sumbu. Ambang 8 px layar. Alt atau tombol snap OFF mematikan.
## Keterbatasan
EPS, AI non-PDF, PSB, RAW: ditolak dengan pesan. HEIC/AVIF/SVGZ bergantung browser/WebView. GIF hanya frame pertama. PDF/AI: mengikuti alur PDF lama. Proyek multi-halaman TIFF: halaman pertama.
Layer yang diputar ditempel lewat kotak pembatasnya; pojok proporsional memakai titik yang bergerak, bukan semua kasus miring.
