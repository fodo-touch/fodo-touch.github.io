# Fodo Touch 1.6.0
Phase 16: tampilan Liquid Glass & Frosted Blur.

## Berkas
Baru: js/appearance.js, css/appearance.css, tests/test_appearance.py. Berubah: index.html, js/app.js, js/version.js, fodo-touch-satu-file.html.

## Catatan
- Pengaturan > Tampilan…; tersimpan di localStorage `fodo-touch:appearance`, terpisah dari pengaturan lama.
- Blur nyata hanya di panel apung, dialog, dan toast. Toolbar/panel memakai transparansi di atas latar gradasi.
- Blur mati pada Mode Performance (termasuk bila Auto memilihnya) atau bila browser tidak mendukung.
- Daftar pilihan dropdown bawaan perangkat tidak bisa diberi efek kaca.
