/**
 * Render ekspor beresolusi tinggi (Phase 13).
 *  - Layer foto yang punya file asli dan diekspor pada ukuran lebih besar dari gambar kerjanya memakai FILE ASLI
 *    (didekode ulang satu per satu, dilepas setelah digambar).
 *  - Dokumen besar dirender per pita (band): kanvas sementara efek/mask hanya seukuran pita, bukan seluruh gambar.
 * Hasil identik dengan renderDocument() bila tidak ada layer beresolusi asli.
 */
import { drawLayers, setHiRes } from './render.js';
import { newCanvas } from './paint.js';
import { allLayers } from './layers.js';
import { corners } from './transform.js';
import { effectPadding, hasEffects } from './effects.js';
import { hasHiRes, hiResSource, originalScale } from './source.js';

const BAND_AREA = 8e6;

/** Kelompokkan layer tingkat atas menjadi "run": layer dasar + layer clipping di atasnya (sama seperti drawLayers). */
function runs(layers) {
  const out = [];
  for (let i = 0; i < layers.length; i++) {
    const run = [layers[i]];
    if (layers[i].type !== 'group') while (layers[i + 1]?.clip && layers[i + 1].type !== 'group') run.push(layers[++i]);
    out.push(run);
  }
  return out;
}

const leavesOf = (run) => run.flatMap((l) => (l.children ? allLayers(l.children) : [l])).filter((l) => l.type === 'image');

/**
 * Lebar ekspor yang membuat foto beresolusi asli terbesar tepat 1 piksel asli = 1 piksel keluaran
 * (null bila tidak ada layer foto yang punya file asli lebih besar dari gambar kerjanya).
 */
export function originalOutputWidth(state) {
  let best = 0;
  for (const layer of allLayers(state.layers)) {
    if (layer.type !== 'image' || !layer.visible || !hasHiRes(layer)) continue;
    const scale = Math.max(Math.abs(layer.scaleX), Math.abs(layer.scaleY), 1e-6);
    best = Math.max(best, Math.round((state.width * originalScale(layer)) / scale));
  }
  return best > state.width ? best : null;
}

/**
 * background null = transparan. onProgress(0..1). Mengembalikan { canvas, hiLayers, workLayers }.
 * Melempar Error berpesan jelas bila memori tidak cukup.
 */
export async function renderDocumentHiRes(state, width, height, background = null, { onProgress } = {}) {
  const sx = width / state.width;
  const sy = height / state.height;
  const canvas = newCanvas(width, height);
  const out = canvas.getContext('2d');
  if (!out || canvas.width !== width) throw new Error('Memori tidak cukup untuk ukuran ekspor ini. Perkecil resolusi.');

  const margin = Math.ceil(Math.max(0, ...allLayers(state.layers).filter(hasEffects).map(effectPadding)) * sy) + (allLayers(state.layers).some(hasEffects) ? 8 : 0);
  const bandH = height * width <= BAND_AREA * 1.5 ? height : Math.max(256, Math.floor(BAND_AREA / width));
  const groups = runs(state.layers);
  const usedHi = new Set();
  const seenWork = new Set();
  let done = 0;
  const total = Math.ceil(height / bandH) * groups.length;

  try {
    for (let y0 = 0; y0 < height; y0 += bandH) {
      const h = Math.min(bandH, height - y0);
      const top = bandH >= height ? 0 : Math.max(0, y0 - margin);
      const bottom = bandH >= height ? height : Math.min(height, y0 + h + margin);
      const band = bandH >= height ? canvas : newCanvas(width, bottom - top);
      const ctx = bandH >= height ? out : band.getContext('2d');
      if (!ctx) throw new Error('Memori tidak cukup untuk ukuran ekspor ini. Perkecil resolusi.');
      ctx.setTransform(sx, 0, 0, sy, 0, -top);

      for (const run of groups) {
        const map = new Map();
        const disposers = [];
        for (const layer of leavesOf(run)) {
          if (!layer.visible) continue;
          const scale = Math.max(Math.abs(layer.scaleX), Math.abs(layer.scaleY));
          if (!hasHiRes(layer) || sx * scale <= 1.001) { seenWork.add(layer.id); continue; }
          // lewati layer yang tidak menyentuh pita ini
          const ys = corners(layer, margin / sy).map((p) => p.y * sy);
          if (Math.max(...ys) < top || Math.min(...ys) > bottom) continue;
          const { source, dispose } = await hiResSource(layer);
          map.set(layer.id, source);
          disposers.push(dispose);
          usedHi.add(layer.id);
        }
        setHiRes(map);
        try { drawLayers(ctx, run); } finally { setHiRes(null); disposers.forEach((d) => d()); }
        onProgress?.(++done / total);
        if (done % 2 === 0) await new Promise((r) => setTimeout(r));
      }
      if (band !== canvas) {
        out.setTransform(1, 0, 0, 1, 0, 0);
        // hanya bagian inti pita (tanpa margin) yang ditempel
        out.drawImage(band, 0, y0 - top, width, h, 0, y0, width, h);
        band.width = band.height = 0;
      }
    }
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  }
  if (background) {
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalCompositeOperation = 'destination-over';
    out.fillStyle = background;
    out.fillRect(0, 0, width, height);
    out.globalCompositeOperation = 'source-over';
  }
  const workOnly = [...seenWork].filter((id) => !usedHi.has(id)).length;
  return { canvas, hiLayers: usedHi.size, workLayers: workOnly };
}
