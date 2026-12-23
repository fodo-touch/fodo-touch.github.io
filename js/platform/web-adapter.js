/**
 * Adapter penyimpanan untuk BROWSER.
 *  - Project internal  : IndexedDB (storage.js), tidak lewat adapter ini.
 *  - Lokasi ekspor    : File System Access API (showDirectoryPicker) bila ada (Chrome/Edge desktop).
 *    Handle folder disimpan di IndexedDB sehingga pilihan diingat; izin diminta ulang bila browser mencabutnya.
 *  - Tanpa API itu (Firefox, Safari, Chrome Android): tidak ada folder kustom; ekspor memakai unduhan
 *    biasa ke folder Unduhan bawaan browser (website tidak bisa memaksa "Download/Fodo Touch").
 */
import { getPref, putPref, deletePref } from '../storage.js';
import { ExportLocationError } from './errors.js';

const KEY = 'export-dir';
const hasPicker = () => typeof window.showDirectoryPicker === 'function';

async function ensurePermission(handle) {
  const options = { mode: 'readwrite' };
  if ((await handle.queryPermission?.(options)) === 'granted') return true;
  // requestPermission butuh gestur pengguna: dipanggil dari tombol Unduh/Ubah lokasi
  return (await handle.requestPermission?.(options)) === 'granted';
}

async function uniqueName(dir, filename) {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  for (let n = 0; n < 500; n++) {
    const candidate = n ? `${stem} (${n + 1})${ext}` : filename;
    try { await dir.getFileHandle(candidate); } catch (error) {
      if (error?.name === 'NotFoundError') return candidate;
      throw error;
    }
  }
  return `${stem}-${Date.now()}${ext}`;
}

export const webAdapter = {
  id: 'web',
  capabilities: { pickFolder: hasPicker, defaultFolder: false, persistentAccess: true },

  /** { custom: bool, label } — label dipakai antarmuka. */
  async describe() {
    if (!hasPicker()) return { custom: false, label: 'Folder Unduhan browser' };
    try {
      const record = await getPref(KEY);
      if (record?.handle) return { custom: true, label: record.name || record.handle.name };
    } catch { /* penyimpanan tidak tersedia */ }
    return { custom: false, label: 'Folder Unduhan browser' };
  },

  async pickFolder() {
    if (!hasPicker()) throw new ExportLocationError('unsupported', 'Browser ini tidak bisa memilih folder. Ekspor memakai folder Unduhan.');
    let handle;
    try { handle = await window.showDirectoryPicker({ id: 'fodo-touch-export', mode: 'readwrite', startIn: 'downloads' }); }
    catch (error) {
      if (error?.name === 'AbortError') return null;
      throw new ExportLocationError('failed', 'Folder tidak bisa dipilih.');
    }
    await putPref(KEY, { handle, name: handle.name });
    return { label: handle.name };
  },

  async clearFolder() { await deletePref(KEY); },

  /** Mengembalikan { label, filename } atau null bila tidak ada folder kustom (pemanggil memakai unduhan biasa). */
  async write(blob, filename) {
    if (!hasPicker()) return null;
    let record;
    try { record = await getPref(KEY); } catch { return null; }
    if (!record?.handle) return null;
    const dir = record.handle;
    try {
      if (!(await ensurePermission(dir))) throw new ExportLocationError('inaccessible', 'Izin ke folder ekspor dicabut.');
      const name = await uniqueName(dir, filename);
      const file = await dir.getFileHandle(name, { create: true });
      const writable = await file.createWritable();
      try { await writable.write(blob); } finally { await writable.close(); }
      return { label: record.name || dir.name, filename: name };
    } catch (error) {
      if (error instanceof ExportLocationError) throw error;
      // folder dihapus/dipindah, izin hilang, atau disk penuh
      if (error?.name === 'QuotaExceededError') throw new ExportLocationError('full', 'Penyimpanan penuh.');
      throw new ExportLocationError('inaccessible', 'Folder ekspor tidak bisa diakses lagi.');
    }
  },
};
