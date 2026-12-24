/** Tampilan antarmuka (Liquid Glass / Frosted Blur). Hanya mengatur variabel CSS; dokumen dan canvas tidak disentuh. */
import { $, el, clamp } from './utils.js';
import { effectiveMode } from './perf.js';

const KEY = 'fodo-touch:appearance';
export const DEFAULTS = { style: 'liquid', button: 'auto', opacity: 68, blur: 14, tint: 235, tintOn: true, reflection: 55, radius: 12, depth: 50 };
const STYLES = [['liquid', 'Liquid Glass'], ['frost', 'Frosted Blur']];
const BUTTONS = [['auto', 'Ikuti tema'], ['liquid', 'Liquid Glass'], ['frost', 'Frosted Blur'], ['solid', 'Solid'], ['outline', 'Outline']];
const SLIDERS = [
  ['opacity', 'Glass Opacity', 30, 95, '%'], ['blur', 'Blur Intensity', 0, 28, ' px'],
  ['reflection', 'Reflection Intensity', 0, 100, '%'], ['radius', 'Corner Radius', 0, 22, ' px'], ['depth', 'Glass Depth', 0, 100, '%'],
];
const TINTS = [['Biru', 228], ['Ungu', 270], ['Indigo', 250], ['Cyan', 200], ['Netral', null]];

/** Membuang nilai rusak atau di luar rentang (localStorage bisa berisi apa saja). */
function clean(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!STYLES.some(([v]) => v === s.style)) s.style = DEFAULTS.style;
  if (!BUTTONS.some(([v]) => v === s.button)) s.button = DEFAULTS.button;
  for (const [key, , min, max] of [...SLIDERS, ['tint', '', 0, 360]]) {
    const n = Number(s[key]);
    s[key] = Number.isFinite(n) ? clamp(n, min, max) : DEFAULTS[key];
  }
  s.tintOn = s.tintOn !== false;
  return s;
}

function load() {
  try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(); }
}

let state = load();
let appSettings = {};
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* mode privat */ } };

const supportsBlur = () => !!window.CSS?.supports?.('(backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))');

export function applyAppearance() {
  const root = document.documentElement;
  const lite = effectiveMode(appSettings) === 'performance';
  root.dataset.ui = state.style;
  root.dataset.btn = state.button === 'auto' ? state.style : state.button;
  root.dataset.blur = supportsBlur() && !lite && state.blur > 0 ? 'on' : 'off';
  const set = (k, v) => root.style.setProperty(k, v);
  set('--g-alpha', state.opacity / 100);
  set('--g-blur', `${state.blur}px`);
  set('--g-hue', state.tint);
  set('--g-sat', state.tintOn ? '34%' : '6%');
  set('--g-refl', state.reflection / 100);
  set('--g-depth', state.depth / 100);
  set('--radius', `${state.radius}px`);
}

function update(patch) {
  state = clean({ ...state, ...patch });
  applyAppearance();
  save();
}

function controls() {
  const note = !supportsBlur() ? 'Perangkat ini tidak mendukung blur; dipakai panel padat sebagai gantinya.'
    : effectiveMode(appSettings) === 'performance' ? 'Mode Performance aktif: blur dimatikan agar editor tetap lancar.' : '';
  const choice = (name, list, key) => el('div', { class: 'ap-choice', role: 'group', 'aria-label': name },
    ...list.map(([value, label]) => el('button', {
      type: 'button', class: 'chip', 'data-ap': `${key}-${value}`, 'aria-pressed': String(state[key] === value),
      onclick: (e) => {
        update({ [key]: value });
        [...e.currentTarget.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      },
    }, label)));
  const slider = ([key, label, min, max, unit]) => {
    const out = el('output', {}, `${state[key]}${unit}`);
    const input = el('input', { type: 'range', min, max, step: 1, 'data-ap': key, 'aria-label': label });
    input.value = state[key];
    input.addEventListener('input', () => { update({ [key]: Number(input.value) }); out.textContent = `${state[key]}${unit}`; });
    return el('label', { class: 'ap-slider' }, el('span', {}, label), out, input);
  };
  const hue = el('input', { type: 'range', class: 'ap-hue', min: 0, max: 360, 'data-ap': 'tint', 'aria-label': 'Glass Tint' });
  hue.value = state.tint;
  const swatches = el('div', { class: 'ap-choice' }, ...TINTS.map(([label, h]) => el('button', {
    type: 'button', class: 'chip', 'data-ap': `tint-${label.toLowerCase()}`,
    onclick: () => { update(h === null ? { tintOn: false } : { tintOn: true, tint: h }); hue.value = state.tint; },
  }, label)));
  hue.addEventListener('input', () => update({ tint: Number(hue.value), tintOn: true }));
  return [
    el('h3', {}, 'Gaya antarmuka'), choice('Gaya antarmuka', STYLES, 'style'),
    note && el('p', { class: 'note' }, note),
    el('div', { class: 'ap-preview', 'aria-hidden': 'true' },
      el('div', { class: 'ap-sample' }, el('b', {}, 'Pratinjau'),
        el('div', { class: 'ap-choice' },
          el('button', { type: 'button', class: 'btn small', tabindex: -1 }, 'Normal'),
          el('button', { type: 'button', class: 'btn small primary', tabindex: -1 }, 'Utama'),
          el('button', { type: 'button', class: 'chip', tabindex: -1, 'aria-pressed': 'true' }, 'Aktif'),
          el('button', { type: 'button', class: 'btn small', tabindex: -1, disabled: true }, 'Mati')))),
    el('h3', {}, 'Gaya tombol'), choice('Gaya tombol', BUTTONS, 'button'),
    el('h3', {}, 'Glass Tint'), swatches, hue,
    ...SLIDERS.map(slider),
  ].filter(Boolean);
}

export function openAppearance() {
  let dialog = $('#appearance');
  if (!dialog) {
    dialog = el('dialog', { id: 'appearance', 'aria-label': 'Tampilan' });
    document.body.append(dialog);
  }
  if (dialog.open) return;
  const paint = () => dialog.replaceChildren(
    el('h2', {}, 'Tampilan'), ...controls(),
    el('div', { class: 'dialog-actions' },
      el('button', { type: 'button', class: 'btn small', 'data-ap': 'reset', onclick: () => { update(DEFAULTS); paint(); } }, 'Atur ulang'),
      el('button', { type: 'button', class: 'btn small primary', 'data-ap': 'done', onclick: () => dialog.close() }, 'Selesai')));
  paint();
  dialog.showModal();
}

/** Dipanggil sekali saat mulai; settings dipakai untuk membaca Mode Performa. */
export function initAppearance(settings) {
  appSettings = settings;
  applyAppearance();
}
