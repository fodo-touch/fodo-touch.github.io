/**
 * Ekspor PSD berlapis (RGB 8-bit, tanpa kompresi). Tiap layer menjadi layer piksel:
 * teks, shape, mask, efek, dan penyesuaian warna ikut "dipanggang" ke piksel.
 * Yang dipertahankan: nama, urutan, grup, opacity, mode blend, visibilitas, clipping.
 */
import { drawLayers } from './render.js';
import { newCanvas } from './paint.js';
import { hasSmart, buildSmartPsd } from './smart.js';

const BLEND = {
  'source-over': 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', darken: 'dark', lighten: 'lite',
  'soft-light': 'sLit', 'hard-light': 'hLit', difference: 'diff', exclusion: 'smud', 'color-dodge': 'div ',
  'color-burn': 'idiv', lighter: 'lddg', hue: 'hue ', saturation: 'sat ', color: 'colr', luminosity: 'lum ',
};
export const MAX_PSD_BYTES = 600 * 1024 * 1024;

class Out {
  constructor() { this.parts = []; this.size = 0; }
  bytes(u8) { this.parts.push(u8); this.size += u8.length; }
  u8(v) { this.bytes(Uint8Array.of(v)); }
  u16(v) { this.bytes(Uint8Array.of((v >> 8) & 255, v & 255)); }
  i16(v) { this.u16(v & 0xffff); }
  u32(v) { this.bytes(Uint8Array.of((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)); }
  i32(v) { this.u32(v >>> 0); }
  ascii(s) { this.bytes(Uint8Array.from(s, (c) => c.charCodeAt(0) & 127)); }
  zeros(k) { if (k > 0) this.bytes(new Uint8Array(k)); }
}

/** Isi blok kecil (nama, info tambahan) ke satu Uint8Array. */
function pack(fn) { const o = new Out(); fn(o); const all = new Uint8Array(o.size); let p = 0; for (const b of o.parts) { all.set(b, p); p += b.length; } return all; }

const pad4 = (len) => (4 - (len % 4)) % 4;

function pascalName(name) {
  const ascii = [...name].map((c) => (c.charCodeAt(0) < 128 && c.charCodeAt(0) >= 32 ? c : '_')).join('').slice(0, 31);
  return pack((o) => { o.u8(ascii.length); o.ascii(ascii); o.zeros(pad4(1 + ascii.length)); });
}

function unicodeName(name) {
  const chars = [...name].flatMap((c) => { const cp = c.codePointAt(0); return cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp]; });
  return pack((o) => { o.u32(chars.length); chars.forEach((c) => o.u16(c)); o.u16(0); });
}

function block(o, key, data) {
  o.ascii('8BIM'); o.ascii(key); o.u32(data.length + pad4(data.length)); o.bytes(data); o.zeros(pad4(data.length));
}

/** Satu record layer: bounds + channel (data dipisah agar bisa ditulis setelah semua record). */
function record(o, rec) {
  o.i32(rec.top); o.i32(rec.left); o.i32(rec.bottom); o.i32(rec.right);
  o.u16(4);
  rec.channels.forEach(([id, data]) => { o.i16(id); o.u32(data.length + 2); });
  o.ascii('8BIM'); o.ascii(rec.blend); o.u8(Math.round(rec.opacity * 255)); o.u8(rec.clip ? 1 : 0);
  o.u8(rec.visible ? 0 : 2); o.u8(0);
  const extra = pack((x) => {
    x.u32(0); x.u32(0); // mask, blending ranges
    x.bytes(pascalName(rec.name));
    block(x, 'luni', unicodeName(rec.name));
    if (rec.section != null) block(x, 'lsct', pack((s) => { s.u32(rec.section); }));
  });
  o.u32(extra.length); o.bytes(extra);
}

const EMPTY = () => [[-1, new Uint8Array(0)], [0, new Uint8Array(0)], [1, new Uint8Array(0)], [2, new Uint8Array(0)]];

/** Render satu layer sendirian pada kanvas seukuran dokumen, lalu pangkas ke area berisi. */
function rasterLayer(state, layer) {
  const { width: W, height: H } = state;
  const canvas = newCanvas(W, H);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  drawLayers(ctx, [{ ...layer, visible: true, opacity: 1, blend: 'source-over', clip: false }]);
  const { data } = ctx.getImageData(0, 0, W, H);
  canvas.width = canvas.height = 0;
  let top = H; let bottom = -1; let left = W; let right = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (data[row + x * 4 + 3]) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
  }
  if (bottom < 0) return { top: 0, left: 0, bottom: 0, right: 0, channels: EMPTY() };
  const w = right - left + 1;
  const h = bottom - top + 1;
  const planes = [0, 1, 2, 3].map(() => new Uint8Array(w * h));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = ((y + top) * W + x + left) * 4;
      const d = y * w + x;
      planes[0][d] = data[s]; planes[1][d] = data[s + 1]; planes[2][d] = data[s + 2]; planes[3][d] = data[s + 3];
    }
  }
  return { top, left, bottom: bottom + 1, right: right + 1, channels: [[-1, planes[3]], [0, planes[0]], [1, planes[1]], [2, planes[2]]] };
}

const base = (layer, extra) => ({
  name: layer.name || 'Layer', opacity: layer.opacity, visible: layer.visible, clip: !!layer.clip, blend: BLEND[layer.blend] || 'norm', ...extra,
});

/** Urutan record PSD: dari bawah ke atas; grup = penanda akhir, anak-anak, lalu header grup. */
function collect(state, layers, records, budget) {
  for (const layer of layers) {
    if (layer.type === 'group') {
      records.push({ ...base(layer, { name: '</Layer group>', opacity: 1, visible: true, blend: 'norm', clip: false }), section: 3, top: 0, left: 0, bottom: 0, right: 0, channels: EMPTY() });
      collect(state, layer.children, records, budget);
      const pass = layer.opacity === 1 && layer.blend === 'source-over';
      records.push({ ...base(layer, { blend: pass ? 'pass' : BLEND[layer.blend] || 'norm', clip: false }), section: 1, top: 0, left: 0, bottom: 0, right: 0, channels: EMPTY() });
    } else if (layer.type === 'empty') {
      records.push({ ...base(layer), top: 0, left: 0, bottom: 0, right: 0, channels: EMPTY() });
    } else {
      const r = rasterLayer(state, layer);
      budget.used += r.channels.reduce((s, [, d]) => s + d.length, 0);
      if (budget.used > MAX_PSD_BYTES) throw new Error('Dokumen terlalu besar untuk PSD. Kurangi jumlah layer atau ukuran kanvas.');
      records.push({ ...base(layer), ...r });
    }
  }
}

/** composite: ImageData seukuran dokumen. Mengembalikan Blob image/vnd.adobe.photoshop. */
export function buildPsd(state, composite) {
  const { width: W, height: H } = state;
  if (hasSmart(state)) return buildSmartPsd(state, composite, rasterLayer);
  if (W > 30000 || H > 30000) throw new Error('PSD maksimal 30000 piksel per sisi');
  const records = [];
  collect(state, state.layers, records, { used: W * H * 4 });
  if (records.length > 32000) throw new Error('Terlalu banyak layer untuk PSD');

  const o = new Out();
  o.ascii('8BPS'); o.u16(1); o.zeros(6); o.u16(4); o.u32(H); o.u32(W); o.u16(8); o.u16(3);
  o.u32(0); // color mode data
  o.u32(0); // image resources

  const info = new Out();
  info.i16(-records.length); // negatif: alpha pertama = transparansi hasil gabungan
  records.forEach((r) => record(info, r));
  records.forEach((r) => r.channels.forEach(([, data]) => { info.u16(0); info.bytes(data); }));
  let infoLen = info.size;
  const infoPad = infoLen % 2;
  infoLen += infoPad;
  o.u32(infoLen + 4 + 4); // panjang seluruh bagian layer & mask
  o.u32(infoLen);
  info.parts.forEach((p) => o.bytes(p));
  o.zeros(infoPad);
  o.u32(0); // global layer mask info

  o.u16(0); // gambar gabungan, tanpa kompresi, planar R G B A
  const { data } = composite;
  const plane = new Uint8Array(W * H);
  for (const c of [0, 1, 2, 3]) {
    for (let i = 0; i < W * H; i++) plane[i] = data[i * 4 + c];
    o.bytes(plane.slice());
  }
  return new Blob(o.parts, { type: 'image/vnd.adobe.photoshop' });
}
