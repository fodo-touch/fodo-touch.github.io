/**
 * Kontrol warna layer terpadu (Phase 13).
 * Satu-satunya tempat yang tahu "layer ini punya warna apa saja" dan "bagaimana mengubahnya".
 * Dipakai oleh toolbar utama (colorbar.js) DAN panel Properti, sehingga tidak ada dua jalur/dua state warna:
 * nilai warna selalu dibaca langsung dari layer di store.
 */
import { getLayer, updateLayer } from './layers.js';

/**
 * Slot warna sebuah layer. nullable = boleh "tanpa warna" (shape/path: tanpa isi atau tanpa garis).
 * fallback = warna awal saat slot kosong diaktifkan kembali.
 */
export function colorSlots(layer) {
  if (!layer || layer.type === 'group' || layer.type === 'image' || layer.type === 'empty') return [];
  if (layer.type === 'text') return [{ key: 'color', label: 'Teks', title: 'Warna teks', history: 'Warna teks', nullable: false }];
  if (layer.type === 'fill') return [{ key: 'color', label: 'Warna', title: 'Warna isi layer', history: 'Ubah warna', nullable: false }];
  if (layer.type === 'shape') {
    const line = layer.shape === 'line';
    return [
      !line && { key: 'fill', label: 'Isi', title: 'Warna isi', history: 'Warna shape', nullable: true, fallback: '#ff6b4a' },
      { key: 'stroke', label: 'Garis', title: 'Warna garis', history: 'Warna garis', nullable: !line, fallback: '#ffffff' },
    ].filter(Boolean);
  }
  return [];
}

/** Nilai yang ditampilkan input: warna layer, atau warna cadangan bila slot kosong. */
export const slotValue = (layer, slot) => layer[slot.key] || slot.fallback || '#000000';

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/**
 * Menghubungkan <input type="color"> ke satu properti warna sebuah layer.
 *  - input  : pratinjau langsung (tidak masuk Undo)
 *  - change : satu langkah Undo (label = slot.history)
 *  - batal  : state dikembalikan ke objek aslinya (tidak ada "perubahan hantu")
 *  - "Tanpa warna" (hanya slot nullable): isi/garis dihapus, satu langkah Undo
 */
export function bindLayerColor(input, { store, id, slot, ui }) {
  input.dataset.layerColor = slot.key;
  input.dataset.layerId = id;
  if (slot.nullable) input.dataset.nullable = 'true';
  let session = null; // { before }

  const begin = () => { session ??= { before: store.state }; return session; };
  const finish = () => { session = null; };

  input.addEventListener('cp-open', begin);
  input.addEventListener('input', () => {
    const { before } = begin();
    store.preview(updateLayer(before, id, { [slot.key]: input.value }));
  });
  input.addEventListener('change', () => {
    if (!session) return;
    const { before } = session;
    finish();
    if (store.state !== before) store.commit(slot.history, store.state);
  });
  // picker ditutup tanpa perubahan (Batal / Selesai dengan warna sama): kembalikan state asli
  input.addEventListener('cp-close', (e) => {
    if (e.detail?.changed || !session) return;
    const { before } = session;
    finish();
    if (store.state !== before) store.preview(before);
  });
  input.addEventListener('fodo-none', () => {
    const before = session?.before ?? store.state;
    finish();
    const layer = getLayer(before, id);
    if (!layer) return;
    const others = colorSlots(layer).filter((s) => s.key !== slot.key && s.nullable);
    // shape tanpa isi DAN tanpa garis tidak terlihat: dicegah agar layer tidak "hilang" diam-diam
    if (layer.type === 'shape' && others.length && !others.some((s) => layer[s.key])) {
      store.preview(before);
      ui?.toast('Shape harus punya isi atau garis. Nyalakan yang lain dulu.');
      return;
    }
    store.commit(`${slot.history} (tanpa)`, updateLayer(before, id, { [slot.key]: null }));
  });
}

/** Menyamakan semua input warna layer yang tampil (toolbar + Properti) dengan state saat ini. */
export function syncColorInputs(store, root = document) {
  const doc = store.state;
  if (!doc) return;
  root.querySelectorAll('input[data-layer-color]').forEach((input) => {
    const layer = getLayer(doc, input.dataset.layerId);
    if (!layer) return;
    const slot = colorSlots(layer).find((s) => s.key === input.dataset.layerColor);
    if (!slot) return;
    const value = slotValue(layer, slot);
    if (!same(input.value, value)) input.value = value;
    input.classList.toggle('is-none', !layer[slot.key]);
  });
}
