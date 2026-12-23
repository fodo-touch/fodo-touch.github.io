/** Smart Object: layer gambar + sumber PNG tertanam. Transformasi hanya mengubah matriks layer. */
import { pixels, newCanvas } from './paint.js';
import { corners } from './transform.js';
import { allLayers } from './layers.js';

/** Bitmap kerja yang sah untuk tiap Smart Object; bila diganti (edit piksel), ekspor PSD ditolak. */
export const bound = new WeakMap();

const problem = (l) => (l.strokes?.length ? 'goresan kuas' : l.mask ? 'mask' : l.effects ? 'efek' : l.adjust ? 'penyesuaian warna' : null);

export async function toSmart(layer) {
  if (layer.type !== 'image') throw new Error('Hanya layer gambar yang bisa jadi Smart Object');
  if (problem(layer)) throw new Error(`Hapus ${problem(layer)} dulu sebelum mengonversi`);
  let blob = layer.original?.blob;
  let width = layer.original?.width;
  let height = layer.original?.height;
  if (blob?.type !== 'image/png') {
    const source = blob ? await createImageBitmap(blob, { imageOrientation: 'from-image' }) : pixels(layer);
    const canvas = newCanvas(source.width, source.height);
    canvas.getContext('2d').drawImage(source, 0, 0);
    ({ width, height } = canvas);
    blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('Gambar terlalu besar');
  }
  const smart = { uuid: crypto.randomUUID(), name: `${layer.name}.png`, blob, width, height };
  bound.set(smart, layer.bitmap);
  return { ...layer, smart };
}

export const hasSmart = (state) => allLayers(state.layers).some((l) => l.smart);

const mode = (b) => (!b || b === 'source-over' ? 'normal' : b === 'lighter' ? 'linear dodge' : b.replace('-', ' '));

/** PSD dengan Smart Object tertanam, ditulis oleh ag-psd. raster(state, layer) berasal dari export-psd.js. */
export async function buildSmartPsd(state, composite, raster) {
  const { writePsdUint8Array } = await import('../vendor/ag-psd.js');
  const linked = new Map();
  const convert = async (l) => {
    const out = { name: l.name || 'Layer', opacity: l.opacity, hidden: !l.visible, clipping: !!l.clip, blendMode: mode(l.blend) };
    if (l.type === 'group') {
      if (l.opacity === 1 && l.blend === 'source-over') out.blendMode = 'pass through';
      out.children = [];
      for (const child of l.children) out.children.push(await convert(child));
      return out;
    }
    if (l.type === 'empty') return out;
    const r = raster(state, l);
    const w = r.right - r.left;
    const h = r.bottom - r.top;
    if (w && h) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (const [id, plane] of r.channels) { const c = id < 0 ? 3 : id; for (let i = 0; i < plane.length; i++) data[i * 4 + c] = plane[i]; }
      Object.assign(out, { left: r.left, top: r.top, imageData: { width: w, height: h, data } });
    }
    if (l.smart) {
      const why = problem(l) || (bound.get(l.smart) !== l.bitmap ? 'perubahan piksel' : null);
      if (why) throw new Error(`Smart Object "${l.name}" memiliki ${why}. Batalkan atau jadikan raster dulu.`);
      const { uuid, name, blob, width, height } = l.smart;
      if (!linked.has(uuid)) linked.set(uuid, { id: uuid, name, data: new Uint8Array(await blob.arrayBuffer()) });
      out.placedLayer = { id: uuid, placed: crypto.randomUUID(), type: 'raster', width, height, transform: corners(l).flatMap((p) => [p.x, p.y]) };
    }
    return out;
  };
  const children = [];
  for (const layer of state.layers) children.push(await convert(layer));
  const bytes = writePsdUint8Array({ width: state.width, height: state.height, children, linkedFiles: [...linked.values()], imageData: composite }, { noBackground: true });
  return new Blob([bytes], { type: 'image/vnd.adobe.photoshop' });
}
