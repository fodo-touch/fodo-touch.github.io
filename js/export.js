/** Ekspor gambar akhir. Dokumen tidak diubah. */
import { drawLayers } from './render.js';
import { newCanvas } from './paint.js';
import { openDialog, field, toast } from './ui.js';
import { deliverFile, shareButton } from './download.js';
import { el, clamp } from './utils.js';
import { buildPdf } from './export-pdf.js';
import { buildSvg } from './export-svg.js';
import { buildPsd } from './export-psd.js';
import { renderDocumentHiRes, originalOutputWidth } from './export-hires.js';
import { maxExportPixels } from './perf.js';
import { exportLocationControl } from './storage-ui.js';

const MAX_SIDE = 12000;
export const FORMATS = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** background null = transparan. Latar ditaruh di belakang agar blending tidak berubah. */
export function renderDocument(state, width, height, background = null) {
  const canvas = newCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / state.width, canvas.height / state.height);
  drawLayers(ctx, state.layers);
  if (background) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

export function encodeImage(canvas, format, quality) {
  const type = FORMATS[format];
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === type) resolve(blob);
      else reject(new Error(`Browser ini tidak bisa membuat file ${format.toUpperCase()}`));
    }, type, quality);
  });
}

const sizeText = (bytes) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
const safeName = (name) => name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim().slice(0, 80) || 'fodo-touch';

export async function exportDialog(state, name, settings = {}) {
  const maxArea = maxExportPixels(settings);
  const fullWidth = originalOutputWidth(state);
  // melebihi batas memori perangkat: tawarkan lebar maksimum yang aman, bukan angka yang pasti ditolak
  const safeWidth = Math.floor(Math.sqrt(maxArea * (state.width / state.height)));
  const originalWidth = fullWidth && Math.min(fullWidth, safeWidth);
  const clamped = !!fullWidth && fullWidth > safeWidth;
  const format = el('select', { 'data-export': 'format' },
    el('option', { value: 'fdo' }, 'FDO (project Fodo Touch, bisa diedit lagi)'),
    el('option', { value: 'png' }, 'PNG (tanpa kehilangan kualitas)'),
    el('option', { value: 'jpg' }, 'JPG (ukuran kecil)'),
    el('option', { value: 'webp' }, 'WebP'),
    el('option', { value: 'pdf' }, 'PDF (satu halaman)'),
    el('option', { value: 'svg' }, 'SVG (vektor + gambar)'),
    el('option', { value: 'psd' }, 'PSD (berlapis, untuk Photoshop)'));
  format.value = 'png'; // pilihan awal tetap PNG
  const qualityValue = el('span', {}, '92%');
  const quality = el('input', {
    type: 'range', min: '10', max: '100', value: '92', 'data-export': 'quality',
    oninput: () => { qualityValue.textContent = `${quality.value}%`; },
  });
  const dimension = (key, value) => el('input', { type: 'number', min: '1', max: String(MAX_SIDE), value: String(value), required: true, inputmode: 'numeric', 'data-export': key });
  const width = dimension('width', state.width);
  const height = dimension('height', state.height);
  const scale = el('select', { 'data-export': 'scale' },
    ...[['0.25', '25%'], ['0.5', '50%'], ['1', '100% (ukuran dokumen)'],
      originalWidth && originalWidth > state.width && ['original', clamped ? `Maksimum perangkat (${originalWidth} px; asli ${fullWidth} px)` : `Resolusi asli foto (${originalWidth} px lebar)`],
      ['2', '200%'], ['custom', 'Kustom']].filter(Boolean)
      .map(([v, label]) => el('option', { value: v }, label)));
  scale.value = '1';
  scale.addEventListener('change', () => {
    if (scale.value === 'custom') return;
    const k = scale.value === 'original' ? originalWidth / state.width : Number(scale.value);
    width.value = Math.max(1, Math.round(state.width * k));
    height.value = Math.max(1, Math.round(state.height * k));
  });
  // lebar dan tinggi menjaga rasio dokumen
  width.addEventListener('input', () => { scale.value = 'custom'; height.value = Math.max(1, Math.round((width.value * state.height) / state.width)); });
  height.addEventListener('input', () => { scale.value = 'custom'; width.value = Math.max(1, Math.round((height.value * state.width) / state.height)); });

  const transparent = el('input', { type: 'checkbox', checked: true, 'data-export': 'transparent' });
  const background = el('input', { type: 'color', value: '#ffffff', 'data-export': 'background' });
  const qualityRow = el('label', { class: 'field' }, el('div', {}, 'Kualitas ', qualityValue), quality);
  const transparentRow = el('label', { class: 'field check' }, 'Latar transparan', transparent);
  const backgroundRow = field('Warna latar', background);
  const resolutionRow = field('Resolusi', scale);
  const sizeRow = el('div', { class: 'row' }, field('Lebar (px)', width), field('Tinggi (px)', height));
  const note = el('p', { class: 'hint', 'data-export': 'note' });
  const NOTES = {
    pdf: 'PDF berisi satu halaman gambar (JPEG), tanpa transparansi.',
    svg: 'Shape, path, teks, warna, dan gambar tetap elemen SVG. Layer dengan mask, efek, penyesuaian warna, atau clipping menjadi gambar PNG di dalam SVG. Gambar foto di SVG memakai resolusi kerja (bukan file asli).',
    psd: 'Setiap layer menjadi layer piksel (teks dan shape tidak bisa diedit lagi, mask dan efek menyatu). Nama, urutan, grup, opacity, blend, tampil/sembunyi, dan clipping dipertahankan. Ukuran selalu sama dengan kanvas dan memakai resolusi kerja (bukan file asli).',
  };
  const sync = () => {
    const f = format.value;
    const flat = f === 'jpg' || f === 'pdf';
    qualityRow.hidden = !['jpg', 'webp', 'pdf'].includes(f);
    transparentRow.hidden = flat || f === 'psd' || f === 'fdo';
    backgroundRow.hidden = f === 'psd' || f === 'fdo' || (!flat && transparent.checked);
    resolutionRow.hidden = sizeRow.hidden = f === 'psd' || f === 'fdo';
    note.hidden = !NOTES[f];
    note.textContent = NOTES[f] || '';
  };
  format.addEventListener('change', sync);
  transparent.addEventListener('change', sync);
  sync();

  const ok = await openDialog({
    title: 'Ekspor gambar',
    confirm: 'Buat file',
    body: [field('Format', format), note, qualityRow, resolutionRow, sizeRow, transparentRow, backgroundRow],
  });
  if (!ok) return;

  const w = clamp(Math.round(Number(width.value)) || 1, 1, MAX_SIDE);
  const h = clamp(Math.round(Number(height.value)) || 1, 1, MAX_SIDE);
  if (w * h > maxArea) { toast(`Terlalu besar untuk memori perangkat ini. Maksimal sekitar ${Math.round(maxArea / 1e6)} megapiksel (sekarang ${(w * h / 1e6).toFixed(1)}).`); return; }

  let blob;
  let previewBlob;
  let usage = null; // { hiLayers, workLayers }
  const f = format.value;
  toast('Merender…');
  try {
    const flat = f === 'jpg' || f === 'pdf';
    const fill = flat || !transparent.checked ? background.value : null;
    if (f === 'fdo') {
      const { createFdo } = await import('./fdo.js');
      blob = await createFdo(state, name);
      const k = Math.min(1, 600 / Math.max(state.width, state.height));
      previewBlob = await encodeImage(renderDocument(state, Math.max(1, Math.round(state.width * k)), Math.max(1, Math.round(state.height * k)), null), 'png');
    } else if (f === 'svg') {
      blob = new Blob([buildSvg(state, w, h, fill)], { type: 'image/svg+xml' });
      previewBlob = blob;
    } else if (f === 'psd') {
      const full = renderDocument(state, state.width, state.height, null);
      const composite = full.getContext('2d').getImageData(0, 0, full.width, full.height);
      full.width = full.height = 0;
      blob = await buildPsd(state, composite);
      const k = Math.min(1, 600 / Math.max(state.width, state.height));
      const small = renderDocument(state, Math.max(1, Math.round(state.width * k)), Math.max(1, Math.round(state.height * k)), null);
      previewBlob = await encodeImage(small, 'png');
    } else {
      const rendered = await renderDocumentHiRes(state, w, h, fill, { onProgress: (p) => { if (p < 1) toast(`Merender… ${Math.round(p * 100)}%`); } });
      const canvas = rendered.canvas;
      usage = { hiLayers: rendered.hiLayers, workLayers: rendered.workLayers };
      const raster = await encodeImage(canvas, f === 'pdf' ? 'jpg' : f, quality.value / 100);
      canvas.width = canvas.height = 0;
      if (f === 'pdf') {
        blob = buildPdf(new Uint8Array(await raster.arrayBuffer()), w, h);
        previewBlob = raster;
      } else blob = previewBlob = raster;
    }
  } catch (error) {
    toast(error.message || 'Gagal mengekspor: memori tidak cukup. Perkecil resolusi atau tutup aplikasi lain.');
    return;
  }

  const filename = `${safeName(name)}.${f}`;
  const url = URL.createObjectURL(previewBlob);
  const save = await openDialog({
    title: 'File siap',
    confirm: 'Unduh',
    cancel: 'Tutup',
    body: [
      el('img', { class: 'export-preview', src: url, alt: 'Pratinjau hasil ekspor' }),
      el('p', { 'data-export': 'info' }, `${filename} · ${f === 'psd' || f === 'fdo' ? state.width : w} × ${f === 'psd' || f === 'fdo' ? state.height : h} px · ${sizeText(blob.size)}`),
      usage && (usage.hiLayers || usage.workLayers) ? el('p', { class: 'hint', 'data-export': 'source' },
        usage.hiLayers ? `${usage.hiLayers} layer foto memakai file asli beresolusi penuh.` : 'Semua layer foto memakai gambar kerja (tidak ada yang perlu file asli pada ukuran ini).',
        usage.hiLayers && usage.workLayers ? ` ${usage.workLayers} layer lain memakai gambar kerja.` : '') : null,
      exportLocationControl(),
      shareButton(blob, filename),
    ].filter(Boolean),
  });
  URL.revokeObjectURL(url);
  if (save) await deliverFile(blob, filename);
}
