/**
 * Pemilih adapter penyimpanan: Android (Capacitor) atau Web. Kode lain hanya bicara ke antarmuka ini:
 *   describe() -> { custom, label }       pickFolder() -> { label } | null       clearFolder()
 *   write(blob, filename) -> { label, filename } | null (null = tidak ada folder kustom: pakai unduhan biasa)
 */
import { webAdapter } from './web-adapter.js';
import { androidAdapter, isNativeAndroid } from './android-adapter.js';

let override = null;
/** Untuk pengujian dan integrasi khusus. */
export const setAdapter = (adapter) => { override = adapter; };

export function getAdapter() {
  if (override) return override;
  return isNativeAndroid() ? androidAdapter : webAdapter;
}
export const platformName = () => getAdapter().id;
