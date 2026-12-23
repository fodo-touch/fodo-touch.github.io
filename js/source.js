/**
 * Dua representasi gambar per layer (Phase 13), tetap terhubung ke layer yang sama:
 *  - Working image : layer.bitmap  — dipakai canvas, tool, dan Undo (ringan).
 *  - Original image: layer.original = { blob, width, height, base }
 *      blob   = file asli (Blob, bukan piksel di RAM), dipakai ekspor beresolusi tinggi dan disimpan di project
 *      base   = bitmap kerja yang diturunkan dari blob itu.
 * Keduanya hanya dianggap cocok selama layer.bitmap === original.base. Operasi yang mengganti bitmap
 * (bg remove, perspective, rasterize, gabung, dll.) otomatis memutus tautan, sehingga ekspor tidak pernah
 * memakai gambar asli yang sudah tidak sesuai dengan hasil edit.
 */
import { newCanvas } from './paint.js';

export const hasOriginal = (layer) =>
  layer?.type === 'image' && !!layer.original && layer.original.base === layer.bitmap && !!layer.bitmap;

/** Faktor pembesaran original terhadap working (>= 1 bila working diperkecil). */
export const originalScale = (layer) => layer.original.width / layer.bitmap.width;

/** Layer yang original-nya lebih besar dari working-nya (ada gunanya untuk ekspor). */
export const hasHiRes = (layer) => hasOriginal(layer) && originalScale(layer) > 1.001;

export function withOriginal(layer, image) {
  if (!image.originalBlob || !image.resized) return layer;
  return { ...layer, original: { blob: image.originalBlob, width: image.originalWidth, height: image.originalHeight, base: layer.bitmap } };
}

/**
 * Kanvas/bitmap beresolusi asli untuk SATU layer: gambar asli didekode ulang dari blob dan goresan kuas
 * (resolusi kerja) ditumpuk di atasnya. Ukurannya = ukuran layer × skala asli. Pemanggil wajib memanggil dispose().
 */
export async function hiResSource(layer) {
  const k = originalScale(layer);
  const { ox = 0, oy = 0, strokes = [] } = layer;
  const original = await createImageBitmap(layer.original.blob, { imageOrientation: 'from-image' });
  const plain = !strokes.length && !ox && !oy
    && Math.abs(layer.width * k - original.width) < 1.5 && Math.abs(layer.height * k - original.height) < 1.5;
  if (plain) return { source: original, dispose: () => original.close() };
  const canvas = newCanvas(Math.round(layer.width * k), Math.round(layer.height * k));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(original, ox * k, oy * k, original.width, original.height);
  original.close();
  ctx.scale(k, k);
  for (const s of strokes) {
    ctx.save();
    ctx.globalAlpha = s.opacity;
    ctx.globalCompositeOperation = s.mode;
    ctx.drawImage(s.image, s.x, s.y);
    ctx.restore();
  }
  return { source: canvas, dispose: () => { canvas.width = canvas.height = 0; } };
}
