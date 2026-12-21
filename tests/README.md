Uji Playwright (python) — butuh `pip install playwright pillow` dan Chromium.
Jalankan server: `cd fodo-touch && python3 -m http.server 8013`, lalu `python3 test_<nama>.py` di folder ini.
Gambar uji (img/hd.jpg 1920x1080, 4k.jpg, 6k.jpg, 8k.jpg, rot.jpg EXIF) tidak disertakan karena besar; buat sendiri dengan ukuran tsb.
test_compat.py: jalankan `make` terhadap Phase 12 (server :8014 dari backup-phase12), lalu `open` terhadap Phase 13 (server :8014 dari fodo-touch).
