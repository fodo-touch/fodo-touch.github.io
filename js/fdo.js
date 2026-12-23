/** Format .fdo: ZIP tanpa kompresi berisi project.json, preview, thumbnail, dan assets/. */
import { packState, unpackState } from './serialize.js';
import { renderDocument } from './export.js';
import { APP_VERSION } from './version.js';

export const FDO_VERSION = 1;
/** Migrasi: MIGRATE[n] mengubah manifest versi n menjadi n+1. Jangan hapus entri lama. */
const MIGRATE = {};
const enc = new TextEncoder();
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (u) => { let c = ~0; for (const b of u) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
const header = (size, fields) => {
  const v = new DataView(new ArrayBuffer(size));
  for (const [at, value, bytes = 2] of fields) bytes === 4 ? v.setUint32(at, value, true) : v.setUint16(at, value, true);
  return new Uint8Array(v.buffer);
};

export async function zip(entries) {
  const out = [];
  const dir = [];
  let offset = 0;
  for (const [name, blob] of entries) {
    const n = enc.encode(name);
    const data = new Uint8Array(await blob.arrayBuffer());
    const sum = crc(data);
    out.push(header(30, [[0, 0x04034b50, 4], [4, 20], [6, 0x800], [14, sum, 4], [18, data.length, 4], [22, data.length, 4], [26, n.length]]), n, data);
    dir.push(header(46, [[0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x800], [16, sum, 4], [20, data.length, 4], [24, data.length, 4], [28, n.length], [42, offset, 4]]), n);
    offset += 30 + n.length + data.length;
  }
  const size = dir.reduce((s, p) => s + p.length, 0);
  out.push(...dir, header(22, [[0, 0x06054b50, 4], [8, entries.length], [10, entries.length], [12, size, 4], [16, offset, 4]]));
  return new Blob(out, { type: 'application/octet-stream' });
}

async function unzip(file) {
  const u = new Uint8Array(await file.arrayBuffer());
  const v = new DataView(u.buffer);
  const end = u.length - 22;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('File .fdo rusak atau terpotong');
  const files = new Map();
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const size = v.getUint32(p + 24, true);
    const nameLength = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nameLength));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = u.subarray(start, start + size);
    if (data.length !== size || crc(data) !== v.getUint32(p + 16, true)) throw new Error(`Aset rusak: ${name}`);
    files.set(name, data);
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return files;
}

const walk = async (value, test, change) => {
  if (test(value)) return change(value);
  if (Array.isArray(value)) return Promise.all(value.map((x) => walk(x, test, change)));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, x]) => [k, await walk(x, test, change)])));
};

const picture = (state, max, type) => {
  const k = Math.min(1, max / Math.max(state.width, state.height));
  const canvas = renderDocument(state, Math.max(1, Math.round(state.width * k)), Math.max(1, Math.round(state.height * k)), null);
  return new Promise((r) => canvas.toBlob(r, type));
};

export async function createFdo(state, name) {
  const assets = new Map();
  const packed = await walk(await packState(state), (v) => v instanceof Blob, (blob) => {
    if (!assets.has(blob)) assets.set(blob, `assets/${assets.size + 1}.${(blob.type.split('/')[1] || 'bin').replace('+xml', '')}`);
    return { $asset: assets.get(blob), type: blob.type };
  });
  const manifest = { format: 'fodo-fdo', formatVersion: FDO_VERSION, appVersion: APP_VERSION, name, state: packed };
  return zip([
    ['project.json', new Blob([JSON.stringify(manifest)])],
    ['preview.png', await picture(state, 1600, 'image/png')],
    ['thumbnail.webp', await picture(state, 320, 'image/webp')],
    ...[...assets].map(([blob, path]) => [path, blob]),
  ]);
}

export async function readFdo(file) {
  const files = await unzip(file);
  let m = JSON.parse(new TextDecoder().decode(files.get('project.json')));
  if (m.format !== 'fodo-fdo' || !Number.isInteger(m.formatVersion)) throw new Error('Bukan project Fodo Touch');
  if (m.formatVersion > FDO_VERSION) throw new Error('Project dibuat oleh Fodo Touch yang lebih baru');
  while (m.formatVersion < FDO_VERSION) m = MIGRATE[m.formatVersion](m);
  const side = (n) => Number.isInteger(n) && n > 0 && n <= 8192;
  if (!side(m.state?.width) || !side(m.state?.height) || !Array.isArray(m.state.layers)) throw new Error('Struktur project tidak valid');
  const packed = await walk(m.state, (v) => typeof v?.$asset === 'string', (v) => {
    const data = files.get(v.$asset);
    if (!data) throw new Error(`Aset hilang: ${v.$asset}`);
    return new Blob([data], { type: v.type });
  });
  return { name: String(m.name || 'Project').slice(0, 60), state: await unpackState(packed) };
}
