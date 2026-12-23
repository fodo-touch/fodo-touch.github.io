/** File cadangan project (.fodo.json): dokumen beserta gambarnya dalam satu file JSON. */
import { packState, unpackState } from './serialize.js';

const toDataURL = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function fromDataURL(url) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(url);
  if (!match) throw new Error('Gambar di file cadangan tidak valid');
  const binary = atob(url.slice(match[0].length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

/** Menelusuri objek dan mengganti nilai yang cocok (async). */
async function swap(value, test, replace) {
  if (test(value)) return replace(value);
  if (Array.isArray(value)) return Promise.all(value.map((v) => swap(v, test, replace)));
  if (!value || typeof value !== 'object') return value;
  const entries = await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await swap(v, test, replace)]));
  return Object.fromEntries(entries);
}

export async function createBackup(state, name) {
  const packed = await swap(await packState(state), (v) => v instanceof Blob, async (v) => ({ $image: await toDataURL(v) }));
  return new Blob([JSON.stringify({ app: 'fodo-touch', version: 1, name, state: packed })], { type: 'application/json' });
}

export async function readBackup(file) {
  const data = JSON.parse(await file.text());
  const { state } = data;
  const side = (v) => Number.isInteger(v) && v > 0 && v <= 8192;
  if (data.app !== 'fodo-touch' || !state || !side(state.width) || !side(state.height) || !Array.isArray(state.layers)) {
    throw new Error('Bukan file cadangan Fodo Touch');
  }
  const packed = await swap(state, (v) => !!v && typeof v.$image === 'string', (v) => fromDataURL(v.$image));
  return { name: String(data.name || 'Cadangan').slice(0, 60), state: await unpackState(packed) };
}
