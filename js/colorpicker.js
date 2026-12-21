/**
 * Pemilih warna Fodo Touch: roda warna (cincin hue + kotak saturasi/kecerahan), slider RGB / CMYK / HSB,
 * kolom angka, dan kode HEX. Menggantikan pemilih bawaan browser untuk semua <input type="color">.
 * Alur event sama dengan input color asli: 'input' selama berubah, 'change' saat Selesai.
 */
import { clamp, hexToRgb, rgbToHex, rgbToHsv, hsvToRgb, rgbToCmyk, cmykToRgb } from './color.js';
import { el } from './utils.js';

const RECENT_KEY = 'fodo-touch:recent-colors';
const MODES = {
  rgb: { label: 'RGB', max: 255, channels: ['R', 'G', 'B'] },
  cmyk: { label: 'CMYK', max: 100, channels: ['C', 'M', 'Y', 'K'] },
  hsb: { label: 'HSB', max: null, channels: ['H', 'S', 'B'] },
};
const HSB_MAX = [360, 100, 100];

const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((c) => hexToRgb(c)).slice(0, 10); } catch { return []; } };
const saveRecent = (hex) => {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...loadRecent().filter((c) => c !== hex)].slice(0, 10))); } catch { /* abaikan */ }
};
const css = (rgb) => `rgb(${rgb.join(',')})`;

let open = null; // pemilih yang sedang terbuka

export function installColorPicker() {
  document.addEventListener('click', (e) => {
    const input = e.target.closest?.('input[type="color"]');
    if (!input || input.disabled) return;
    e.preventDefault(); // cegah pemilih bawaan browser
    openColorPicker(input);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); open.cancel(); }
  }, true);
}

export function closeColorPicker(commit = true) { if (open) (commit ? open.done : open.cancel)(); }

export function openColorPicker(input) {
  if (open) {
    if (open.input === input) return;
    open.done();
  }
  const start = (hexToRgb(input.value) ? input.value : '#000000').toLowerCase();
  let rgb = hexToRgb(start);
  let hsv = rgbToHsv(rgb);
  let cmyk = rgbToCmyk(rgb);
  let mode = 'rgb';
  let frame = 0;
  let lastSent = start;

  /* ---------- sinkronisasi ---------- */
  const setRgb = (next, keep = {}) => {
    rgb = next.map((v) => clamp(Math.round(v), 0, 255));
    const h = rgbToHsv(rgb);
    hsv = [h[1] === 0 || h[2] === 0 ? hsv[0] : h[0], h[1], h[2]];
    cmyk = keep.cmyk || rgbToCmyk(rgb);
    sync();
  };
  const setHsv = (next) => {
    hsv = [clamp(next[0], 0, 360), clamp(next[1], 0, 1), clamp(next[2], 0, 1)];
    rgb = hsvToRgb(hsv);
    cmyk = rgbToCmyk(rgb);
    sync();
  };

  const send = () => {
    frame = 0;
    const hex = rgbToHex(rgb);
    if (hex === lastSent) return;
    lastSent = hex;
    input.value = hex;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  /* ---------- tampilan ---------- */
  const canvas = el('canvas', { class: 'cp-canvas', 'aria-label': 'Roda warna: seret cincin untuk rona, kotak untuk saturasi dan kecerahan', role: 'img' });
  const ctx = canvas.getContext('2d');
  const ring = document.createElement('canvas');
  let geo = { c: 0, R: 0, ringW: 0, rIn: 0, side: 0, x0: 0, y0: 0, dpr: 1 };

  function layout() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const size = Math.max(120, Math.round(rect.width * dpr));
    canvas.width = canvas.height = ring.width = ring.height = size;
    const c = size / 2;
    const R = c - 2 * dpr;
    const ringW = R * 0.2;
    const rIn = R - ringW - 3 * dpr;
    const side = rIn * 1.38;
    geo = { c, R, ringW, rIn, side, x0: c - side / 2, y0: c - side / 2, dpr };
    const r = ring.getContext('2d');
    r.lineWidth = ringW + 1;
    for (let a = 0; a < 360; a++) {
      r.beginPath();
      r.arc(c, c, R - ringW / 2, ((a - 0.6) * Math.PI) / 180, ((a + 1.6) * Math.PI) / 180);
      r.strokeStyle = `hsl(${a} 100% 50%)`;
      r.stroke();
    }
    drawWheel();
  }

  function marker(x, y, radius, fill) {
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 2.5 * geo.dpr; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, radius + 1.5 * geo.dpr, 0, Math.PI * 2);
    ctx.lineWidth = 1 * geo.dpr; ctx.strokeStyle = '#000a'; ctx.stroke();
  }

  function drawWheel() {
    const { c, R, ringW, side, x0, y0, dpr } = geo;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(ring, 0, 0);
    ctx.fillStyle = css(hsvToRgb([hsv[0], 1, 1]));
    ctx.fillRect(x0, y0, side, side);
    let g = ctx.createLinearGradient(x0, 0, x0 + side, 0);
    g.addColorStop(0, '#fff'); g.addColorStop(1, '#fff0');
    ctx.fillStyle = g; ctx.fillRect(x0, y0, side, side);
    g = ctx.createLinearGradient(0, y0, 0, y0 + side);
    g.addColorStop(0, '#0000'); g.addColorStop(1, '#000');
    ctx.fillStyle = g; ctx.fillRect(x0, y0, side, side);
    const a = (hsv[0] * Math.PI) / 180;
    marker(c + Math.cos(a) * (R - ringW / 2), c + Math.sin(a) * (R - ringW / 2), ringW * 0.36, css(hsvToRgb([hsv[0], 1, 1])));
    marker(x0 + hsv[1] * side, y0 + (1 - hsv[2]) * side, 7 * dpr, css(rgb));
  }

  let dragMode = null;
  const pointAt = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height];
  };
  const dragTo = (e) => {
    const [x, y] = pointAt(e);
    if (dragMode === 'hue') {
      let deg = (Math.atan2(y - geo.c, x - geo.c) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      setHsv([deg, hsv[1], hsv[2]]);
    } else if (dragMode === 'sv') {
      setHsv([hsv[0], clamp((x - geo.x0) / geo.side, 0, 1), 1 - clamp((y - geo.y0) / geo.side, 0, 1)]);
    }
  };
  canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = pointAt(e);
    const dist = Math.hypot(x - geo.c, y - geo.c);
    const slack = 8 * geo.dpr;
    const inSquare = x >= geo.x0 - slack && x <= geo.x0 + geo.side + slack && y >= geo.y0 - slack && y <= geo.y0 + geo.side + slack;
    if (inSquare && dist < geo.R - geo.ringW) dragMode = 'sv';
    else if (dist >= geo.rIn && dist <= geo.R + slack) dragMode = 'hue';
    else return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    dragTo(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (dragMode) dragTo(e); });
  const stopDrag = () => { dragMode = null; };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  /* ---------- slider & angka ---------- */
  const rows = el('div', { class: 'cp-rows' });
  const rowRefs = [];
  const channelValue = (i) => (mode === 'rgb' ? rgb[i] : mode === 'cmyk' ? Math.round(cmyk[i] * 100) : Math.round([hsv[0], hsv[1] * 100, hsv[2] * 100][i]));
  const channelMax = (i) => (mode === 'rgb' ? 255 : mode === 'cmyk' ? 100 : HSB_MAX[i]);

  function applyChannel(i, raw) {
    const v = clamp(Number(raw) || 0, 0, channelMax(i));
    if (mode === 'rgb') { const next = [...rgb]; next[i] = v; setRgb(next); }
    else if (mode === 'cmyk') {
      const next = [...cmyk]; next[i] = v / 100;
      setRgb(cmykToRgb(next), { cmyk: next });
    } else {
      const next = [hsv[0], hsv[1], hsv[2]]; next[i] = i === 0 ? v : v / 100;
      setHsv(next);
    }
  }

  function trackStops(i) {
    if (mode === 'rgb') return [0, 255].map((v) => { const n = [...rgb]; n[i] = v; return css(n); });
    if (mode === 'cmyk') return [0, 1].map((v) => { const n = [...cmyk]; n[i] = v; return css(cmykToRgb(n)); });
    if (i === 0) return Array.from({ length: 7 }, (_, k) => css(hsvToRgb([k * 60, Math.max(hsv[1], 0.0001), Math.max(hsv[2], 0.0001)])));
    const lo = [...hsv]; const hi = [...hsv]; lo[i] = 0; hi[i] = 1;
    return [css(hsvToRgb(lo)), css(hsvToRgb(hi))];
  }

  function buildRows() {
    rowRefs.length = 0;
    rows.replaceChildren(...MODES[mode].channels.map((name, i) => {
      const range = el('input', { type: 'range', min: 0, max: channelMax(i), step: 1, 'aria-label': `${MODES[mode].label} ${name}`, 'data-cp': `${mode}-${name}` });
      const number = el('input', { type: 'number', min: 0, max: channelMax(i), step: 1, inputmode: 'numeric', 'aria-label': `Nilai ${name}`, 'data-cp-num': `${mode}-${name}` });
      range.addEventListener('input', () => applyChannel(i, range.value));
      number.addEventListener('input', () => { if (number.value !== '') applyChannel(i, number.value); });
      number.addEventListener('blur', () => { number.value = channelValue(i); });
      rowRefs.push({ range, number });
      return el('div', { class: 'cp-row' }, el('span', { class: 'cp-ch' }, name), range, number,
        el('span', { class: 'cp-unit' }, mode === 'rgb' ? '' : mode === 'cmyk' ? '%' : i === 0 ? '°' : '%'));
    }));
  }

  const tabs = el('div', { class: 'cp-tabs', role: 'tablist' });
  const tabButtons = Object.entries(MODES).map(([key, m]) => {
    const b = el('button', { type: 'button', role: 'tab', 'data-cp-tab': key, onclick: () => { mode = key; buildRows(); sync(); } }, m.label);
    return [key, b];
  });
  tabs.append(...tabButtons.map(([, b]) => b));

  const hex = el('input', { type: 'text', class: 'cp-hex-input', maxlength: 7, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Kode HEX', 'data-cp-hex': '' });
  hex.addEventListener('input', () => {
    const parsed = hexToRgb(hex.value);
    hex.classList.toggle('bad', !parsed);
    if (parsed) setRgb(parsed);
  });
  hex.addEventListener('blur', () => { hex.classList.remove('bad'); hex.value = rgbToHex(rgb); });
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); hex.blur(); } });

  const newSwatch = el('span', { class: 'cp-new', 'aria-label': 'Warna baru' });
  const oldSwatch = el('button', { type: 'button', class: 'cp-old', title: 'Kembali ke warna awal', 'aria-label': 'Warna awal, ketuk untuk kembali', onclick: () => setRgb(hexToRgb(start)) });
  oldSwatch.style.background = start;
  const note = el('p', { class: 'cp-note' }, 'CMYK dihitung sederhana dari RGB (tanpa profil ICC). Hasil cetak nyata bisa berbeda.');
  const recentBox = el('div', { class: 'cp-recent', 'aria-label': 'Warna terakhir dipakai' });
  loadRecent().forEach((c) => {
    const b = el('button', { type: 'button', class: 'cp-chip', title: c, 'aria-label': `Warna ${c}`, onclick: () => setRgb(hexToRgb(c)) });
    b.style.background = c;
    recentBox.append(b);
  });

  function sync() {
    const current = rgbToHex(rgb);
    newSwatch.style.background = current;
    if (document.activeElement !== hex) { hex.value = current; hex.classList.remove('bad'); }
    tabButtons.forEach(([key, b]) => b.setAttribute('aria-selected', String(key === mode)));
    note.hidden = mode !== 'cmyk';
    rowRefs.forEach(({ range, number }, i) => {
      range.value = channelValue(i);
      if (document.activeElement !== number) number.value = channelValue(i);
      range.style.setProperty('--track', `linear-gradient(to right, ${trackStops(i).join(',')})`);
    });
    if (geo.c) drawWheel();
    if (!frame) frame = requestAnimationFrame(send);
  }

  const close = (restore) => {
    cancelAnimationFrame(frame);
    document.removeEventListener('pointerdown', outside, true);
    if (restore && input.value !== start) {
      input.value = start;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    panel.remove();
    resizeObserver.disconnect();
    open = null;
  };
  /* 'cp-close' memberi tahu pemilik input apakah ada perubahan (Phase 13: pengikat warna layer memakainya
     untuk mengembalikan state asli saat dibatalkan). Dikirim SEBELUM 'change' agar urutannya jelas. */
  const closed = (changed) => input.dispatchEvent(new CustomEvent('cp-close', { bubbles: true, detail: { changed } }));
  const done = () => {
    const finalHex = rgbToHex(rgb);
    if (input.value !== finalHex) { input.value = finalHex; input.dispatchEvent(new Event('input', { bubbles: true })); }
    const changed = finalHex !== start;
    if (changed) saveRecent(finalHex);
    close(false);
    closed(changed);
    if (changed) input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const cancel = () => { close(true); closed(false); };
  /* "Tanpa warna": hanya untuk input yang menandai dirinya nullable (isi/garis shape dan path). */
  const none = () => {
    close(false);
    input.dispatchEvent(new CustomEvent('fodo-none', { bubbles: true }));
    closed(true);
  };

  const panel = el('div', { class: 'cp', role: 'dialog', 'aria-label': 'Pemilih warna' },
    el('div', { class: 'cp-head' }, el('b', {}, 'Warna'), el('div', { class: 'cp-swatches' }, oldSwatch, newSwatch)),
    el('div', { class: 'cp-body' },
      el('div', { class: 'cp-wheel' }, canvas),
      el('div', { class: 'cp-controls' }, tabs, rows,
        el('label', { class: 'cp-hex' }, el('span', {}, 'HEX'), hex),
        recentBox.childElementCount ? el('div', { class: 'cp-recent-wrap' }, el('span', { class: 'cp-ch' }, 'Terakhir'), recentBox) : null,
        note)),
    el('div', { class: 'cp-actions' },
      input.dataset.nullable === 'true' ? el('button', { type: 'button', class: 'btn small cp-none', 'data-cp-none': '', title: 'Hapus warna ini (transparan)', onclick: none }, 'Tanpa warna') : null,
      el('button', { type: 'button', class: 'btn small', 'data-cp-cancel': '', onclick: cancel }, 'Batal'),
      el('button', { type: 'button', class: 'btn small primary', 'data-cp-done': '', onclick: done }, 'Selesai')));

  /* mengetuk di luar pemilih (selain input warna lain) = selesai */
  function outside(e) {
    if (panel.contains(e.target) || e.target.closest?.('input[type="color"]')) return;
    done();
  }

  open = { input, done, cancel };
  input.dispatchEvent(new CustomEvent('cp-open', { bubbles: true }));
  (input.closest('dialog') || document.body).append(panel);
  const resizeObserver = new ResizeObserver(() => layout());
  resizeObserver.observe(canvas);
  buildRows();
  sync();
  layout();
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
}
