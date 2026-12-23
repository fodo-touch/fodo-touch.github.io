/**
 * Adapter penyimpanan untuk ANDROID (Capacitor). BELUM DIUJI di perangkat: kerangka siap pakai.
 * Membutuhkan plugin native "FodoStorage" (lihat ../../android-native/README.md) karena Capacitor Filesystem
 * sendiri tidak mengekspos Storage Access Framework (SAF) maupun MediaStore.
 *
 *  - Project internal : tetap IndexedDB di WebView (storage.js), ditambah penyimpanan persisten (persist()).
 *  - Lokasi awal     : Download/Fodo Touch lewat MediaStore (Android 10+, tanpa izin penyimpanan).
 *  - Folder pilihan  : ACTION_OPEN_DOCUMENT_TREE + takePersistableUriPermission (tidak meminta MANAGE_EXTERNAL_STORAGE).
 *  - Pengiriman data : blob ditulis bertahap ke cache lewat @capacitor/filesystem, lalu plugin menyalinnya
 *                      ke tujuan (menghindari satu string base64 raksasa lewat jembatan).
 *
 * Kontrak plugin FodoStorage (semua mengembalikan Promise):
 *   pickExportFolder()                         -> { uri, name } | { cancelled: true }
 *   checkFolder({ uri })                       -> { accessible: boolean }
 *   copyToFolder({ uri, sourceUri, filename, mime })   -> { name }   // SAF, nama unik otomatis
 *   saveToDownloads({ sourceUri, filename, mime, subfolder }) -> { name, path }   // MediaStore
 */
import { getPref, putPref, deletePref } from '../storage.js';
import { ExportLocationError } from './errors.js';

const KEY = 'export-dir-android';
const CHUNK = 3 * 1024 * 512; // kelipatan 3 byte agar potongan base64 bisa digabung (1.5 MB)

const cap = () => window.Capacitor;
export const isNativeAndroid = () => !!cap()?.isNativePlatform?.() && cap().getPlatform?.() === 'android';
const plugin = (name) => cap().Plugins?.[name] ?? cap().registerPlugin?.(name);

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Menulis blob ke cache aplikasi secara bertahap. Mengembalikan { uri, path }. */
async function stageBlob(blob, filename) {
  const fs = plugin('Filesystem');
  const path = `export-staging/${Date.now()}-${filename.replace(/[^\w.-]+/g, '_')}`;
  let first = true;
  for (let offset = 0; offset < blob.size || first; offset += CHUNK) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + CHUNK).arrayBuffer());
    const data = toBase64(bytes);
    if (first) await fs.writeFile({ path, data, directory: 'CACHE', recursive: true });
    else await fs.appendFile({ path, data, directory: 'CACHE' });
    first = false;
  }
  const { uri } = await fs.getUri({ path, directory: 'CACHE' });
  return { uri, path };
}
const unstage = (path) => plugin('Filesystem').deleteFile({ path, directory: 'CACHE' }).catch(() => {});

export const androidAdapter = {
  id: 'android',
  capabilities: { pickFolder: () => true, defaultFolder: true, persistentAccess: true },

  async describe() {
    try {
      const record = await getPref(KEY);
      if (record?.uri) return { custom: true, label: record.name || 'Folder pilihan' };
    } catch { /* abaikan */ }
    return { custom: false, label: 'Download/Fodo Touch' };
  },

  async pickFolder() {
    const result = await plugin('FodoStorage').pickExportFolder();
    if (!result || result.cancelled) return null;
    await putPref(KEY, { uri: result.uri, name: result.name });
    return { label: result.name };
  },

  async clearFolder() { await deletePref(KEY); },

  async write(blob, filename) {
    const record = await getPref(KEY).catch(() => null);
    const mime = blob.type || 'application/octet-stream';
    let staged;
    try {
      staged = await stageBlob(blob, filename);
      if (record?.uri) {
        const { accessible } = await plugin('FodoStorage').checkFolder({ uri: record.uri });
        if (!accessible) throw new ExportLocationError('inaccessible', 'Folder ekspor tidak bisa diakses lagi.');
        const out = await plugin('FodoStorage').copyToFolder({ uri: record.uri, sourceUri: staged.uri, filename, mime });
        return { label: record.name || 'Folder pilihan', filename: out.name || filename };
      }
      const out = await plugin('FodoStorage').saveToDownloads({ sourceUri: staged.uri, filename, mime, subfolder: 'Fodo Touch' });
      return { label: 'Download/Fodo Touch', filename: out.name || filename };
    } catch (error) {
      if (error instanceof ExportLocationError) throw error;
      throw new ExportLocationError(record?.uri ? 'inaccessible' : 'failed', error?.message || 'Gagal menyimpan file.');
    } finally {
      if (staged) unstage(staged.path);
    }
  },
};
