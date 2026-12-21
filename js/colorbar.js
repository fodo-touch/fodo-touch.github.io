/**
 * Palet warna kontekstual di toolbar utama: mengikuti layer aktif.
 *   Shape / Path (Pen) -> Isi + Garis    Teks -> Teks    Layer Warna -> Warna
 * Layer tanpa properti warna (gambar, grup, kosong) tidak menampilkan kontrol apa pun.
 * Swatch warna alat (#color, dipakai Brush/Shape baru/Teks baru, dll.) tetap ada, tetapi disembunyikan
 * bila tidak relevan, agar toolbar ringkas.
 */
import { $, el } from './utils.js';
import { getActive, isLocked } from './layers.js';
import { bindLayerColor, colorSlots, slotValue, syncColorInputs } from './layercolor.js';

/** Alat yang memakai warna alat (#color). Alat lain hanya menampilkan swatch ini bila tidak ada warna layer. */
const TOOL_COLOR = new Set(['brush', 'gradient', 'shape', 'text', 'pen', 'select', 'lasso', 'wand', 'eyedropper']);

export function createColorBar({ store, ui }) {
  const host = $('#layer-colors');
  const global = $('#color');
  let signature = '';

  function render(tool) {
    const doc = store.state;
    const layer = doc && getActive(doc);
    const slots = colorSlots(layer);
    const off = !!layer && isLocked(doc, layer.id);
    const sig = [layer?.id, layer?.type, layer?.shape, off, slots.map((s) => `${s.key}:${layer[s.key] ? 1 : 0}`).join(',')].join('|');
    host.hidden = !slots.length;
    global.hidden = !!slots.length && !TOOL_COLOR.has(tool?.id);
    if (sig === signature) { syncColorInputs(store, host); return; }
    signature = sig;
    host.replaceChildren(...slots.map((slot) => {
      const input = el('input', {
        type: 'color', class: 'color-swatch lc-swatch', value: slotValue(layer, slot), disabled: off,
        'aria-label': `${slot.title} (layer ${layer.name})`, title: `${slot.title}${off ? ' — layer terkunci' : ''}`,
        'data-lc': slot.key,
      });
      input.classList.toggle('is-none', !layer[slot.key]);
      bindLayerColor(input, { store, id: layer.id, slot, ui });
      return el('div', { class: 'lc-item' }, input, el('span', { class: 'lc-label' }, slot.label));
    }));
  }

  /** Pratinjau berjalan: nilai di toolbar & Properti ikut berubah tanpa membangun ulang elemen. */
  const sync = () => syncColorInputs(store);
  return { render, sync };
}
