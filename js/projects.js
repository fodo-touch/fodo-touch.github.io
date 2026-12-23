/** Menghubungkan editor dengan penyimpanan project: simpan manual, simpan otomatis, buka, ganti nama, hapus. */
import { putProject, getProject, deleteProject, listProjects, getMeta, putMeta } from './storage.js';
import { packState, unpackState, packedBytes } from './serialize.js';
import { renderDocument } from './export.js';
import { toast } from './ui.js';
import { uid } from './utils.js';

const THUMB = 240;
const AUTOSAVE_DELAY = 2000;
/** Versi format rekaman project. Rekaman Phase 12 tidak punya field ini dan tetap bisa dibuka. */
export const SCHEMA = 13;

export function createProjects({ editor, settings = {}, onChange, onSaved }) {
  const { store } = editor;
  let id = null; // project tersimpan yang sedang dibuka
  let session = 0; // naik setiap dokumen diganti
  let saving = null;
  let persisted = false;
  let autoTimer = 0;
  let paused = false; // project yang sedang dibuka baru dihapus: jangan "dihidupkan lagi" oleh autosave
  let warnedFull = false;
  const autoOn = () => settings.autosave !== false;

  const unsaved = () => !!store.state && (!id || store.dirty);
  /** Dokumen baru baru ikut disimpan otomatis setelah ada satu perubahan, bukan sekadar dibuka. */
  const edited = () => store.history.entries.length > 1;

  async function write() {
    const mine = session;
    const { state, name } = store;
    const projectId = id || `${uid()}${Math.random().toString(36).slice(2, 7)}`;
    const k = Math.min(1, THUMB / Math.max(state.width, state.height));
    const thumb = renderDocument(state, Math.round(state.width * k), Math.round(state.height * k)).toDataURL();
    const packed = await packState(state);
    const now = Date.now();
    await putProject(
      { id: projectId, name, width: state.width, height: state.height, updatedAt: now, thumb, bytes: packedBytes(packed), schema: SCHEMA },
      { state: packed, schema: SCHEMA },
    );
    if (mine === session) {
      id = projectId;
      store.markSaved(state, name);
      onSaved?.();
    }
  }

  function save({ silent = false } = {}) {
    if (!store.state) return Promise.resolve(false);
    if (saving) return saving;
    paused = false;
    if (!silent) toast('Menyimpan…');
    // meminta browser tidak menghapus data saat ruang menipis
    if (!persisted) { persisted = true; navigator.storage?.persist?.().catch(() => {}); }
    saving = write()
      .then(() => { warnedFull = false; if (!silent) toast('Project disimpan'); return true; })
      .catch((error) => {
        const full = error?.name === 'QuotaExceededError';
        if (!silent || !full || !warnedFull) toast(full ? 'Penyimpanan browser penuh. Hapus project lama.' : 'Gagal menyimpan project');
        if (full) warnedFull = true;
        return false;
      })
      .finally(() => { saving = null; onChange(); });
    return saving;
  }

  /* ---------- Simpan otomatis ---------- */
  function scheduleAutosave() {
    clearTimeout(autoTimer);
    if (!autoOn() || !store.state) return;
    autoTimer = setTimeout(runAutosave, AUTOSAVE_DELAY);
  }
  async function runAutosave() {
    clearTimeout(autoTimer);
    if (!autoOn() || paused || !store.state || !unsaved()) return;
    if (!id && !edited()) return;
    if (saving) { await saving; if (unsaved()) scheduleAutosave(); return; }
    const ok = await save({ silent: true });
    // ada perubahan baru selagi menyimpan: simpan lagi
    if (ok && unsaved()) scheduleAutosave();
  }
  store.on('change', scheduleAutosave);
  store.on('meta', scheduleAutosave);
  const flushAutosave = () => { if (autoTimer) runAutosave(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushAutosave(); });
  window.addEventListener('pagehide', flushAutosave);

  return {
    list: listProjects,
    unsaved,
    get currentId() { return id; },
    get autosaving() { return autoOn(); },
    /** Dipanggil saat pengaturan simpan otomatis berubah. */
    applySettings() { if (autoOn()) scheduleAutosave(); else clearTimeout(autoTimer); },

    /** Dipanggil setelah dokumen baru/gambar dibuka. */
    detach() { clearTimeout(autoTimer); id = null; session++; paused = false; onChange(); },

    /** Mengembalikan true bila tersimpan. */
    save,

    async open(meta) {
      try {
        const record = await getProject(meta.id);
        const state = await unpackState(record.state);
        clearTimeout(autoTimer);
        editor.openProject(meta.name, state);
        id = meta.id;
        session++;
        paused = false;
        onChange();
        return true;
      } catch {
        toast('Project tidak bisa dibuka');
        return false;
      }
    },

    /** Mengganti nama project tersimpan. Bila project itu sedang dibuka, judul di editor ikut berganti. */
    async rename(projectId, name) {
      const clean = String(name).trim().slice(0, 60);
      if (!clean) throw new Error('Nama tidak boleh kosong');
      const meta = await getMeta(projectId);
      if (!meta) throw new Error('Project tidak ditemukan');
      await putMeta({ ...meta, name: clean });
      if (projectId === id) store.rename(clean, { persisted: true });
      onChange();
      return clean;
    },

    /** Ukuran project (byte). Project Phase 12 belum menyimpannya: dihitung dari datanya sekali, lalu dicatat. */
    async sizeOf(meta) {
      if (Number.isFinite(meta.bytes)) return meta.bytes;
      const record = await getProject(meta.id);
      const bytes = packedBytes(record?.state);
      const fresh = await getMeta(meta.id);
      if (fresh) await putMeta({ ...fresh, bytes });
      return bytes;
    },

    async remove(projectId) {
      await deleteProject(projectId);
      if (projectId === id) {
        id = null;
        session++;
        paused = true;
        clearTimeout(autoTimer);
        store.markUnsaved();
      }
      onChange();
    },
  };
}
