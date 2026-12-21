# android-native — plugin FodoStorage (STATUS: BELUM DIUJI di perangkat)

Adapter JS (`js/platform/android-adapter.js`) sudah diuji hanya dengan **mock** Capacitor (lihat tests). File Java di folder ini
adalah **kerangka referensi** yang mengikuti kontrak adapter; belum pernah dikompilasi atau dijalankan di emulator/perangkat.
Anggap sebagai titik awal, bukan fitur yang sudah terbukti.

## Langkah integrasi
1. `npm i @capacitor/core @capacitor/android @capacitor/filesystem` lalu `npx cap init` / `npx cap add android`.
2. Arahkan `webDir` ke folder repo web ini (atau salin ke `www/`), lalu `npx cap sync android`.
3. Salin `FodoStoragePlugin.java` ke `android/app/src/main/java/com/fodotouch/app/` (sesuaikan nama package).
4. Daftarkan di `MainActivity.java`: `registerPlugin(FodoStoragePlugin.class);` sebelum `super.onCreate(...)`.
5. `android/app/build.gradle`: tambahkan `implementation "androidx.documentfile:documentfile:1.0.1"`.
6. `AndroidManifest.xml` — hanya jika `minSdk` < 29:
   `<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28"/>`
   **Jangan** menambahkan `MANAGE_EXTERNAL_STORAGE`.
7. Build: `npx cap open android` → Run, atau `cd android && ./gradlew assembleDebug`.

## Kontrak
| Metode | Masukan | Hasil |
|---|---|---|
| `pickExportFolder()` | – | `{uri,name}` atau `{cancelled:true}` (SAF + izin persisten) |
| `checkFolder({uri})` | uri pohon SAF | `{accessible}` |
| `copyToFolder({uri,sourceUri,filename,mime})` | – | `{name}` (nama unik otomatis) |
| `saveToDownloads({sourceUri,filename,mime,subfolder})` | – | `{name,path}` (MediaStore → `Download/Fodo Touch`) |

Kode galat `FOLDER_UNAVAILABLE` dipetakan adapter ke `ExportLocationError` sehingga UI meminta folder baru.

## Yang harus diuji di perangkat nyata
Android 9, 10, 13, 14: ekspor ke Download/Fodo Touch; pilih folder SAF; restart aplikasi (izin persisten bertahan);
hapus/pindahkan folder lalu ekspor (harus minta ulang); berkas besar (>50 MB); nama bentrok.
