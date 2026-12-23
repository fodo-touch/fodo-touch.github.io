/**
 * Penyimpanan di browser:
 *  - preferensi : localStorage
 *  - project     : IndexedDB, dua store agar daftar project tidak memuat gambar:
 *      'projects' (ringkasan + thumbnail) dan 'data' (layer + blob gambar)
 */
const KEY = 'fodo-touch:settings';
/* Phase 13: autosave ke project, Mode Performa, dan dialog impor gambar besar.
   maxImageSide 'auto' = ikut Mode Performa; angka (2048/4096) = batas manual dari Phase 12. */
const DEFAULTS = {
  maxImageSide: 'auto', grid: false, snap: true, checkerboard: true,
  autosave: true, performanceMode: 'auto', importPrompt: 'ask',
};

export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}

export function saveSettings(settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* mode privat: abaikan */ }
}

let database;
const OPEN_TIMEOUT = 6000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Satu percobaan membuka IndexedDB. Gagal bila diblokir, ditolak, atau tidak menjawab dalam OPEN_TIMEOUT. */
function openOnce() {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, value) => { if (!settled) { settled = true; clearTimeout(timer); fn(value); } };
    const timer = setTimeout(() => done(reject, new Error('IndexedDB tidak menjawab')), OPEN_TIMEOUT);
    let request;
    try { request = indexedDB.open('fodo-touch', 1); } catch (error) { done(reject, error); return; }
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
      request.result.createObjectStore('data', { keyPath: 'id' });
    };
    request.onblocked = () => done(reject, new Error('IndexedDB diblokir tab lain'));
    request.onerror = () => done(reject, request.error);
    request.onsuccess = () => {
      const conn = request.result;
      if (settled) { conn.close(); return; } // jawaban datang terlambat: jangan bocorkan koneksi
      // koneksi ditutup browser / tab lain: lupakan agar operasi berikutnya membuka koneksi baru
      conn.onversionchange = () => { conn.close(); if (database === promise) database = undefined; };
      conn.onclose = () => { if (database === promise) database = undefined; };
      done(resolve, conn);
    };
  });
}

let promise;
/** Membuka koneksi dengan beberapa percobaan: kegagalan sesaat tidak lagi membuat daftar project "hilang". */
function db() {
  if (!database) {
    promise = (async () => {
      let last;
      for (let attempt = 0; attempt < 4; attempt++) {
        try { return await openOnce(); } catch (error) { last = error; await wait(250 * (attempt + 1)); }
      }
      throw last;
    })();
    database = promise;
    const mine = promise;
    mine.catch(() => { if (database === mine) database = undefined; });
  }
  return database;
}

/** Melupakan koneksi yang ada (mis. setelah halaman dipulihkan dari cache back/forward). */
export function resetStorage() {
  const old = database;
  database = undefined;
  old?.then((conn) => conn.close(), () => {});
}

const RETRYABLE = new Set(['InvalidStateError', 'UnknownError', 'TransactionInactiveError']);

/** Menjalankan operasi dalam satu transaksi; selesai hanya bila benar-benar tersimpan. */
async function transaction(stores, mode, work) {
  for (let attempt = 0; ; attempt++) {
    try {
      const tx = (await db()).transaction(stores, mode);
      return await new Promise((resolve, reject) => {
        const result = work(...stores.map((name) => tx.objectStore(name)));
        tx.oncomplete = () => resolve(result?.result);
        tx.onerror = tx.onabort = () => reject(tx.error || new DOMException('Transaksi dibatalkan', 'AbortError'));
      });
    } catch (error) {
      // koneksi mati (ditutup browser): buka ulang sekali lalu coba lagi
      if (attempt === 0 && (RETRYABLE.has(error?.name) || /tidak menjawab|diblokir/.test(error?.message || ''))) { resetStorage(); continue; }
      throw error;
    }
  }
}

export const getMeta = (id) => transaction(['projects'], 'readonly', (p) => p.get(id));
export const putMeta = (meta) => transaction(['projects'], 'readwrite', (p) => p.put(meta));

export const listProjects = async () =>
  (await transaction(['projects'], 'readonly', (p) => p.getAll())).sort((a, b) => b.updatedAt - a.updatedAt);

export const putProject = (meta, data) => transaction(['projects', 'data'], 'readwrite', (p, d) => {
  p.put(meta);
  d.put({ id: meta.id, ...data });
});

export const getProject = (id) => transaction(['data'], 'readonly', (d) => d.get(id));

export const deleteProject = (id) => transaction(['projects', 'data'], 'readwrite', (p, d) => {
  p.delete(id);
  d.delete(id);
});

/* Draf otomatis disimpan di store 'data' dengan awalan "draft:" (tidak muncul di daftar project). */
const draftRange = () => IDBKeyRange.bound('draft:', 'draft:￿');

export const listDrafts = async () =>
  (await transaction(['data'], 'readonly', (d) => d.getAll(draftRange()))).sort((a, b) => b.updatedAt - a.updatedAt);

export async function putDraft(record, keep) {
  await transaction(['data'], 'readwrite', (d) => d.put(record));
  const old = (await listDrafts()).slice(keep);
  if (old.length) await transaction(['data'], 'readwrite', (d) => old.forEach((r) => d.delete(r.id)));
}

export const deleteDraft = (id) => transaction(['data'], 'readwrite', (d) => d.delete(id));

/* Font pengguna: disimpan di store 'data' dengan awalan "font:" (tidak muncul di daftar project). */
const fontRange = () => IDBKeyRange.bound('font:', 'font:\uffff');
export const listFonts = () => transaction(['data'], 'readonly', (d) => d.getAll(fontRange()));
export const putFont = (record) => transaction(['data'], 'readwrite', (d) => d.put(record));
export const deleteFont = (id) => transaction(['data'], 'readwrite', (d) => d.delete(id));

/* Preferensi biner (mis. handle folder ekspor) di store 'data' dengan awalan "pref:" (tidak muncul di daftar project). */
export const getPref = async (key) => (await transaction(['data'], 'readonly', (d) => d.get(`pref:${key}`)))?.value;
export const putPref = (key, value) => transaction(['data'], 'readwrite', (d) => d.put({ id: `pref:${key}`, value, updatedAt: Date.now() }));
export const deletePref = (key) => transaction(['data'], 'readwrite', (d) => d.delete(`pref:${key}`));

/** Perkiraan pemakaian penyimpanan browser: { usage, quota, persisted } (null bila tidak didukung). */
export async function storageEstimate() {
  try {
    const estimate = await navigator.storage?.estimate?.();
    const persisted = await navigator.storage?.persisted?.();
    return { usage: estimate?.usage ?? null, quota: estimate?.quota ?? null, persisted: persisted ?? null };
  } catch { return { usage: null, quota: null, persisted: null }; }
}
