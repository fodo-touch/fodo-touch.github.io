/** Dialog impor gambar besar (hanya muncul bila gambar melewati batas optimasi). */
import { el, formatBytes } from './utils.js';
import { openDialog } from './ui.js';
import { workingSide, workingSize } from './perf.js';

const mp = (w, h) => `${((w * h) / 1e6).toFixed(1).replace('.', ',')} MP`;

/**
 * info = { width, height, bytes, name }. Mengembalikan { side, remember } atau null bila pengguna membatalkan.
 * side = sisi terpanjang gambar kerja yang dipilih. Gambar asli SELALU tetap disimpan untuk ekspor.
 */
export async function importLargeDialog(info, settings, extraCount = 0) {
  const smart = workingSide(settings);
  const options = [
    ['smart', `Optimasi Cerdas (disarankan) — ${smart} px`, smart],
    ['light', 'Preview ringan — 2048 px', 2048],
    ['mid', 'Preview seimbang — 3072 px', 3072],
    ['high', 'Preview tinggi — 4096 px (lebih berat)', 4096],
  ];
  const state = { choice: 'smart' };
  const detail = el('p', { class: 'note', 'data-import-detail': '' });
  const paint = () => {
    const side = options.find(([id]) => id === state.choice)[2];
    const work = workingSize(info.width, info.height, side);
    detail.replaceChildren(
      el('div', {}, `Asli: ${info.width} × ${info.height} px (${mp(info.width, info.height)}, ${formatBytes(info.bytes)})`),
      el('div', {}, `Gambar kerja: ${work.width} × ${work.height} px (${mp(work.width, work.height)})`),
      el('div', {}, 'File asli tidak diubah dan tetap dipakai saat ekspor beresolusi penuh.'));
  };
  const radios = options.map(([id, label]) => {
    const input = el('input', { type: 'radio', name: 'import-quality', value: id, checked: id === state.choice, 'data-import-choice': id });
    input.addEventListener('change', () => { state.choice = id; paint(); });
    return el('label', { class: 'field check' }, label, input);
  });
  const remember = el('input', { type: 'checkbox', 'data-import-remember': '' });
  paint();
  const ok = await openDialog({
    title: 'Gambar beresolusi tinggi',
    confirm: 'Lanjutkan', cancel: 'Batal',
    body: [
      el('p', {}, `“${info.name}”${extraCount ? ` dan ${extraCount} gambar lain` : ''} lebih besar dari batas yang nyaman untuk perangkat ini.`),
      ...radios, detail,
      el('label', { class: 'field check' }, 'Selalu pakai Optimasi Cerdas, jangan tanya lagi', remember),
    ],
  });
  if (!ok) return null;
  return { side: options.find(([id]) => id === state.choice)[2], remember: remember.checked };
}
