/**
 * Profil perangkat dan Mode Performa (Phase 13).
 * Mode TIDAK PERNAH mengubah file/gambar asli: hanya memengaruhi resolusi kerja saat impor,
 * resolusi preview di canvas, dan anggaran memori Undo. Ekspor selalu memakai sumber terbaik yang ada.
 */

export const MODES = {
  auto: { label: 'Auto', hint: 'Menyesuaikan dengan kemampuan perangkat dan kelancaran editing.' },
  performance: { label: 'Performance', hint: 'Paling lancar: resolusi kerja dan preview lebih rendah.' },
  balanced: { label: 'Balanced', hint: 'Seimbang antara kualitas tampilan dan kelancaran.' },
  quality: { label: 'Quality', hint: 'Preview paling tajam; memakai lebih banyak memori dan tenaga.' },
};

/** Parameter tiap mode konkret. Satuan area = piksel dokumen yang dikomposit. */
const CONFIG = {
  performance: { workingSide: 2048, restArea: 6e6, interactArea: 1.2e6, smoothing: 'low', historyMB: 128, exportArea: 16.7e6 },
  balanced: { workingSide: 3072, restArea: 12e6, interactArea: 2.5e6, smoothing: 'medium', historyMB: 256, exportArea: 25e6 },
  quality: { workingSide: 4096, restArea: Infinity, interactArea: 5e6, smoothing: 'high', historyMB: 384, exportArea: 36e6 },
};

export function deviceProfile() {
  const nav = globalThis.navigator || {};
  const memory = nav.deviceMemory ?? null; // GB, dibulatkan browser; tidak ada di Safari/Firefox
  const cores = nav.hardwareConcurrency ?? null;
  const coarse = !!globalThis.matchMedia?.('(pointer: coarse)').matches;
  return { memory, cores, coarse };
}

/** Skor 0..4 -> mode dasar untuk "Auto". Nilai tak dikenal dianggap sedang. */
export function autoTier(profile = deviceProfile()) {
  const m = profile.memory ?? 4;
  const c = profile.cores ?? 4;
  let score = (m >= 8 ? 2 : m >= 4 ? 1 : 0) + (c >= 8 ? 2 : c >= 4 ? 1 : 0);
  if (profile.coarse) score -= 1; // layar sentuh = kemungkinan ponsel: lebih hemat
  return score >= 4 ? 'quality' : score >= 2 ? 'balanced' : 'performance';
}

const ORDER = ['performance', 'balanced', 'quality'];

/** Mode "Auto" bisa turun satu tingkat bila editing terasa berat (lihat reportFrame). */
let autoShift = 0;
let slow = 0; // rata-rata bergerak waktu komposit (ms)
let fast = 0;

export function reportFrame(ms) {
  slow = slow * 0.85 + ms * 0.15;
  if (slow > 60 && autoShift > -1) { autoShift--; slow = 20; fast = 0; }
  else if (slow < 12) { fast++; if (fast > 240 && autoShift < 0) { autoShift++; fast = 0; } } else fast = 0;
}

export function effectiveMode(settings) {
  const chosen = settings?.performanceMode || 'auto';
  if (chosen !== 'auto') return CONFIG[chosen] ? chosen : 'balanced';
  const base = ORDER.indexOf(autoTier());
  return ORDER[Math.max(0, Math.min(ORDER.length - 1, base + autoShift))];
}

export const modeConfig = (settings) => CONFIG[effectiveMode(settings)];

/**
 * Sisi terpanjang gambar kerja (working image) saat impor.
 * maxImageSide angka = batas manual (Phase 12); 'auto' mengikuti Mode Performa.
 */
export function workingSide(settings) {
  const manual = Number(settings?.maxImageSide);
  if (Number.isFinite(manual) && manual > 0) return manual;
  return modeConfig(settings).workingSide;
}

/** Batas piksel ekspor yang aman untuk perangkat ini (tidak lebih kecil dari batas Phase 12 = 16,7 MP). */
export function maxExportPixels(settings) {
  const { memory } = deviceProfile();
  const byDevice = memory == null ? 25e6 : memory >= 8 ? 50e6 : memory >= 4 ? 33e6 : 16.7e6;
  return Math.max(16.7e6, Math.min(byDevice, modeConfig(settings).exportArea * 1.4));
}

/**
 * Perlu dioptimalkan? Ya bila sisi terpanjangnya melebihi batas kerja.
 * Ukuran file dilaporkan tetapi bukan penentu: foto JPEG kecil resolusinya tetap ringan di RAM.
 */
export const needsOptimization = (width, height, settings) => Math.max(width, height) > workingSide(settings);

/** Ukuran kerja (tanpa memperbesar) yang menjaga rasio. */
export function workingSize(width, height, side) {
  const k = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), scale: k };
}
