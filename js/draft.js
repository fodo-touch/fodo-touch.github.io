/**
 * Draf otomatis: perubahan yang belum disimpan dicatat beberapa detik kemudian,
 * terpisah dari project tersimpan (tidak pernah menimpanya). Dipulihkan dari beranda.
 */
import { putDraft, deleteDraft } from './storage.js';
import { packState } from './serialize.js';
import { uid } from './utils.js';

const DELAY = 2500;
const KEEP = 3;

export function createDraft(store) {
  const fresh = () => `draft:${uid()}${Math.random().toString(36).slice(2, 6)}`;
  let key = fresh();
  let timer = 0;
  let written = null; // state yang sudah ada di draf
  let queue = Promise.resolve();

  const run = (job) => { queue = queue.then(job).catch(() => { /* penyimpanan penuh/ditolak: draf dilewati */ }); return queue; };

  function flush() {
    clearTimeout(timer);
    const id = key;
    const { state, name } = store;
    if (!state) return queue;
    if (!store.dirty) {
      // termasuk draf hasil pemulihan yang kini sudah disimpan
      written = null;
      return run(() => deleteDraft(id));
    }
    if (written === state) return queue;
    written = state;
    return run(async () => putDraft({ id, name, updatedAt: Date.now(), state: await packState(state) }, KEEP));
  }

  store.on('change', () => {
    clearTimeout(timer);
    timer = setTimeout(flush, DELAY);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  return {
    flush,
    get id() { return key; },
    /** Dokumen lain dibuka. id diisi saat memulihkan draf yang ada. */
    begin(id) { clearTimeout(timer); key = id || fresh(); written = null; },
    /** Perubahan sengaja dibuang. */
    discard() { clearTimeout(timer); written = null; const id = key; return run(() => deleteDraft(id)); },
  };
}
