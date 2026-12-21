/**
 * Pengelolaan memori gambar (Phase 13). ImageBitmap memegang memori native/GPU yang baru dibebaskan saat GC
 * lama berjalan; di perangkat berRAM kecil itu menumpuk ketika banyak gambar dibuka-tutup. Fungsi ini menutup
 * (close) bitmap yang PASTI tidak dipakai lagi: tidak ada di state mana pun yang masih bisa dicapai
 * (riwayat Undo/Redo + dokumen saat ini).
 */
import { allLayers } from './layers.js';

const isBitmap = (v) => typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap;

function bitmapsOf(states) {
  const out = new Set();
  for (const state of states) {
    if (!state?.layers) continue;
    for (const layer of allLayers(state.layers)) {
      if (isBitmap(layer.bitmap)) out.add(layer.bitmap);
      if (isBitmap(layer.original?.base)) out.add(layer.original.base);
    }
  }
  return out;
}

export const stats = { closed: 0 };

/** Menutup bitmap milik `discarded` yang tidak muncul di `kept`. Mengembalikan jumlah yang ditutup. */
export function releaseBitmaps(discarded, kept) {
  const keep = bitmapsOf(kept);
  let n = 0;
  for (const bitmap of bitmapsOf(discarded)) {
    if (keep.has(bitmap)) continue;
    try { bitmap.close(); n++; } catch { /* sudah tertutup */ }
  }
  stats.closed += n;
  return n;
}
