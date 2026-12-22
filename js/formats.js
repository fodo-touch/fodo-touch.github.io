/** Phase 14: mengenali file dari isinya, lalu mengubahnya ke PNG/JPEG/WebP/PDF/PSD yang dipahami alur impor lama. */
const RAW = /\.(cr2|cr3|nef|arw|dng|orf|rw2|raf|pef|srw)$/i;
const fail = (m) => { throw new Error(m); };
const rename = (file, ext, type, data = file) =>
  new File([data], `${file.name.replace(/\.[^.]+$/, '') || 'Gambar'}.${ext}`, { type });

export function sniff(bytes, name = '') {
  const s = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  if (RAW.test(name)) return 'raw';
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('\xFF\xD8\xFF')) return 'jpeg';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.startsWith('BM')) return 'bmp';
  if (s.startsWith('\0\0\x01\0')) return 'ico';
  if (s.startsWith('II*\0') || s.startsWith('MM\0*')) return 'tiff';
  if (s.startsWith('8BPS')) return s.charCodeAt(5) === 2 ? 'psb' : 'psd';
  if (s.slice(4, 8) === 'ftyp') return /avif|avis/.test(s.slice(8, 40)) ? 'avif' : /hei|mif1|msf1/.test(s.slice(8, 40)) ? 'heic' : 'unknown';
  if (s.includes('%PDF-')) return 'pdf';
  if (s.startsWith('%!PS') || s.startsWith('\xC5\xD0\xD3\xC6')) return 'eps';
  if (s.startsWith('\x1F\x8B') && /\.svgz$/i.test(name)) return 'svgz';
  if (/<svg[\s>]/i.test(s) || /\.svg$/i.test(name)) return 'svg';
  return 'unknown';
}

const toPng = async (file, source, width, height) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(source, 0, 0, width, height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return blob ? rename(file, 'png', 'image/png', blob) : fail('Gambar terlalu besar untuk dikonversi');
};

async function svg(file, text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg') fail('SVG rusak');
  const unit = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  const len = (a) => { const m = /^\s*([\d.]+)\s*([a-z]*)\s*$/i.exec(root.getAttribute(a) || ''); return m ? Number(m[1]) * (unit[m[2]] || 0) : 0; };
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  let w = len('width');
  let h = len('height');
  if (box[2] > 0 && box[3] > 0) {
    if (!w && !h) [w, h] = [box[2], box[3]];
    w ||= (h * box[2]) / box[3];
    h ||= (w * box[3]) / box[2];
  } else {
    w ||= 300; h ||= 150;
    root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  const long = Math.max(w, h);
  const k = Math.min(4096, Math.max(2048, long)) / long;
  const width = Math.max(1, Math.round(w * k));
  const height = Math.max(1, Math.round(h * k));
  root.setAttribute('width', width);
  root.setAttribute('height', height);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await toPng(file, img, width, height);
  } finally { URL.revokeObjectURL(url); }
}

async function tiff(file) {
  const { default: UTIF } = await import('../vendor/utif.js');
  const buffer = await file.arrayBuffer();
  const [page] = UTIF.decode(buffer);
  const w = page?.t256?.[0];
  const h = page?.t257?.[0];
  if (!w || !h || w * h > 40e6) fail('TIFF rusak atau terlalu besar (maks. 40 MP)');
  UTIF.decodeImage(buffer, page);
  const rgba = new Uint8ClampedArray(UTIF.toRGBA8(page));
  const canvas = Object.assign(document.createElement('canvas'), { width: page.width, height: page.height });
  canvas.getContext('2d').putImageData(new ImageData(rgba, page.width, page.height), 0, 0);
  return toPng(file, canvas, page.width, page.height);
}

export async function normalizeFile(file) {
  const kind = sniff(new Uint8Array(await file.slice(0, 1024).arrayBuffer()), file.name);
  const ai = /\.ai$/i.test(file.name);
  if (['png', 'jpeg', 'webp'].includes(kind)) return file.type === `image/${kind}` ? file : new File([file], file.name, { type: `image/${kind}` });
  if (kind === 'pdf') return rename(file, 'pdf', 'application/pdf');
  if (ai) fail('File AI ini tidak PDF-compatible. Simpan ulang di Illustrator dengan "Create PDF Compatible File", atau ekspor ke SVG/PDF.');
  if (kind === 'psd') return rename(file, 'psd', 'image/vnd.adobe.photoshop');
  if (kind === 'psb') fail('PSB belum didukung. Simpan sebagai PSD.');
  if (kind === 'eps') fail('EPS/PostScript belum didukung. Konversi ke PDF atau SVG.');
  if (kind === 'raw') fail('RAW kamera belum didukung. Konversi ke JPG atau TIFF.');
  if (kind === 'svg') return svg(file, await file.text());
  if (kind === 'svgz') return svg(file, await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  if (kind === 'tiff') return tiff(file);
  if (['gif', 'bmp', 'ico', 'avif', 'heic'].includes(kind)) {
    let bitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { fail(`${kind.toUpperCase()} tidak bisa didekode di perangkat/browser ini`); }
    try { return await toPng(file, bitmap, bitmap.width, bitmap.height); } finally { bitmap.close(); }
  }
  return fail('Format file tidak dikenali');
}

export async function prepareFiles(files, toast) {
  const out = [];
  const errors = [];
  for (const file of files) {
    try { out.push(await normalizeFile(file)); } catch (e) { errors.push(`${file.name}: ${e.message}`); }
  }
  if (errors.length) toast(errors.join(' · '));
  return out;
}
