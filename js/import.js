import { rememberBlob } from './serialize.js';
import { workingSize } from './perf.js';

/** Decode file gambar menjadi ImageBitmap kerja. Sumber asli tetap disimpan sebagai Blob (bukan piksel di RAM). */
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const HARD_MAX_AREA = 4096 * 4096;

export const isSupported = (file) => TYPES.includes(file.type);

/**
 * Ukuran gambar (sudah memperhitungkan orientasi EXIF) tanpa mendekode seluruh piksel ke RAM:
 * elemen <img> cukup membaca header. null bila browser menolak.
 */
export function readImageSize(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const done = (value) => { URL.revokeObjectURL(url); img.onload = img.onerror = null; img.removeAttribute('src'); resolve(value); };
    img.onload = () => done(img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => done(null);
    img.src = url;
  });
}

/** Pratinjau informasi impor tanpa mendekode: dipakai dialog "gambar besar". */
export async function inspectImage(file) {
  const size = await readImageSize(file);
  return size ? { ...size, bytes: file.size, name: file.name } : null;
}

/**
 * options.side = sisi terpanjang gambar kerja (0 = tanpa batas selain batas keras 16,7 MP).
 * Gambar yang diperkecil menyimpan file aslinya (originalBlob) agar ekspor bisa memakai resolusi penuh.
 */
export async function decodeImage(file, options = 4096) {
  const side = typeof options === 'number' ? options : options.side;
  const imageOrientation = 'from-image';
  const size = await readImageSize(file);
  let bitmap;
  let width;
  let height;
  if (size) {
    ({ width, height } = size);
    const cap = Math.min(side || Infinity, Math.sqrt(HARD_MAX_AREA * (width / height)), Math.sqrt(HARD_MAX_AREA * (height / width)));
    const target = workingSize(width, height, Math.min(cap, Math.max(width, height)));
    // dekode langsung ke ukuran kerja: tidak pernah menahan versi penuh di RAM
    bitmap = await createImageBitmap(file, target.scale < 1
      ? { imageOrientation, resizeWidth: target.width, resizeHeight: target.height, resizeQuality: 'high' }
      : { imageOrientation });
  } else {
    // header tak terbaca: cara lama (dekode penuh lalu perkecil)
    const full = await createImageBitmap(file, { imageOrientation });
    ({ width, height } = full);
    const target = workingSize(width, height, Math.min(side || Infinity, Math.sqrt(HARD_MAX_AREA * (width / height))));
    bitmap = target.scale < 1
      ? await createImageBitmap(full, { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: 'high' })
      : full;
    if (bitmap !== full) full.close();
  }
  const resized = bitmap.width < width || bitmap.height < height;
  // salinan di memori: file asli di galeri bisa berubah sebelum project disimpan
  const originalBlob = new Blob([await file.arrayBuffer()], { type: file.type });
  if (!resized) rememberBlob(bitmap, originalBlob);
  const name = file.name.replace(/\.[^.]+$/, '') || 'Gambar';
  return {
    bitmap, name, resized, original: `${width}×${height}`,
    originalBlob, originalWidth: width, originalHeight: height, bytes: file.size,
  };
}
