/**
 * Dokumen <-> bentuk yang bisa disimpan. Setiap layer gambar menjadi satu blob
 * (goresan kuas dilebur). Riwayat Undo tidak ikut disimpan.
 */
import { pixels, newCanvas } from './paint.js';
import { bound } from './smart.js';
import { hasOriginal } from './source.js';

/** Blob yang sudah pernah dibuat, agar gambar yang tak berubah tidak dikodekan ulang. */
const blobs = new WeakMap();

/** Menyimpan salinan file asli sebagai sumber blob (hemat ruang untuk JPG). */
export const rememberBlob = (bitmap, blob) => blobs.set(bitmap, blob);

const toBlob = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Gagal mengodekan gambar'))), 'image/png');
});

function encode(layer) {
  const key = layer.strokes?.length ? layer.strokes : layer.bitmap;
  if (key && blobs.has(key)) return Promise.resolve(blobs.get(key));
  let source = pixels(layer);
  if (!source.toBlob) {
    const canvas = newCanvas(source.width, source.height);
    canvas.getContext('2d').drawImage(source, 0, 0);
    source = canvas;
  }
  // toBlob mengambil salinan saat dipanggil, jadi edit berikutnya tidak ikut
  const promise = toBlob(source);
  return key ? promise.then((blob) => { blobs.set(key, blob); return blob; }) : promise;
}

/** Kanvas mask (layer atau seleksi) dikodekan PNG; blob lama dipakai ulang. */
async function packCanvas(canvas) {
  if (!blobs.has(canvas)) blobs.set(canvas, await toBlob(canvas));
  return blobs.get(canvas);
}

/** Dikembalikan sebagai kanvas karena mask bisa diedit lagi. */
async function unpackCanvas(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = newCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  blobs.set(canvas, blob);
  return canvas;
}

async function packLayer(layer) {
  if (layer.children) return { ...layer, children: await Promise.all(layer.children.map(packLayer)) };
  const { mask } = layer;
  const encoded = mask && packCanvas(mask.image);
  let record = { ...layer };
  if (layer.type === 'image') {
    const { bitmap, strokes, ox, oy, original, ...rest } = layer;
    if (hasOriginal(layer)) {
      // Phase 13: simpan file asli (+ goresan kuas sebagai patch PNG kecil); gambar kerja dibuat ulang dari file itu
      // saat dibuka. Hemat ruang dan tautan ke resolusi penuh tetap utuh setelah edit.
      record = {
        ...rest, blob: original.blob, hasOriginal: true, ox, oy,
        work: { width: bitmap.width, height: bitmap.height }, originalSize: { width: original.width, height: original.height },
        strokes: await Promise.all((strokes || []).map(async (st) => ({ ...st, image: await packCanvas(st.image) }))),
      };
    } else record = { ...rest, blob: await encode(layer) };
  }
  if (mask) record.mask = { ...mask, image: await encoded };
  return record;
}

async function unpackLayer(record) {
  if (record.children) return { ...record, children: await Promise.all(record.children.map(unpackLayer)) };
  let layer = { ...record };
  if (record.type === 'image') {
    const { blob, hasOriginal: linked, work, originalSize, ...rest } = record;
    let bitmap;
    if (linked && work) {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image', resizeWidth: work.width, resizeHeight: work.height, resizeQuality: 'high' });
      const strokes = await Promise.all((rest.strokes || []).map(async (st) => ({ ...st, image: await unpackCanvas(st.image) })));
      layer = { ...rest, bitmap, strokes, original: { blob, width: originalSize.width, height: originalSize.height, base: bitmap } };
    } else {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      rememberBlob(bitmap, blob);
      layer = { ...rest, bitmap };
    }
  }
  if (layer.smart) bound.set(layer.smart, layer.bitmap);
  if (record.mask) layer.mask = { ...record.mask, image: await unpackCanvas(record.mask.image) };
  return layer;
}

export async function packState(state) {
  const layers = Promise.all(state.layers.map(packLayer));
  const selection = state.selection?.mask
    ? { ...state.selection, mask: await packCanvas(state.selection.mask) }
    : state.selection;
  return { ...state, selection, layers: await layers };
}

export async function unpackState(packed) {
  const selection = packed.selection?.mask
    ? { ...packed.selection, mask: await unpackCanvas(packed.selection.mask) }
    : packed.selection;
  return { ...packed, selection, layers: await Promise.all(packed.layers.map(unpackLayer)) };
}

/** Ukuran project yang sudah dikemas (byte): semua Blob gambar + perkiraan data layer (JSON). */
export function packedBytes(value) {
  const blobBytes = (v) => {
    if (v instanceof Blob) return v.size;
    if (Array.isArray(v)) return v.reduce((sum, x) => sum + blobBytes(x), 0);
    if (!v || typeof v !== 'object') return 0;
    return Object.values(v).reduce((sum, x) => sum + blobBytes(x), 0);
  };
  let meta = 0;
  try { meta = JSON.stringify(value, (_, v) => (v instanceof Blob ? 0 : v))?.length ?? 0; } catch { /* abaikan */ }
  return blobBytes(value) + meta;
}
