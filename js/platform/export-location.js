/**
 * Lokasi ekspor: mengingat folder pilihan, memakainya otomatis, dan meminta lokasi baru bila folder tak bisa diakses.
 * Antarmuka tidak peduli Web atau Android: semuanya lewat adapter (index.js).
 */
import { getAdapter } from './index.js';
import { ExportLocationError } from './errors.js';

export const describeLocation = () => getAdapter().describe();
export const canPickFolder = () => !!getAdapter().capabilities.pickFolder();

export const chooseFolder = () => getAdapter().pickFolder();
export const resetLocation = () => getAdapter().clearFolder();

/**
 * Menyimpan file ke lokasi ekspor.
 * onInaccessible(error) dipanggil bila folder pilihan hilang: kembalikan true untuk memilih folder baru.
 * Hasil: { label, filename } bila tersimpan di folder; null bila pemanggil harus memakai unduhan biasa.
 */
export async function saveToExportLocation(blob, filename, { onInaccessible } = {}) {
  const adapter = getAdapter();
  try {
    return await adapter.write(blob, filename);
  } catch (error) {
    if (!(error instanceof ExportLocationError)) throw error;
    if (error.code === 'inaccessible' && onInaccessible && (await onInaccessible(error))) {
      const picked = await adapter.pickFolder();
      if (picked) return adapter.write(blob, filename); // satu kali coba lagi dengan folder baru
    }
    throw error;
  }
}
