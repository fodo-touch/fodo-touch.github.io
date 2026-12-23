/**
 * Satu-satunya sumber kebenaran dokumen.
 *  - preview : perubahan sementara (drag/slider), hanya digambar ulang
 *  - change  : perubahan tetap, panel ikut diperbarui
 */
import { Emitter } from './utils.js';
import { History } from './history.js';
import { releaseBitmaps } from './memory.js';

export class Store extends Emitter {
  state = null;
  name = '';
  history = new History();

  constructor() {
    super();
    // bitmap yang tak terjangkau lagi (riwayat terpangkas / dokumen ditutup) dilepas, bukan menunggu GC
    this.history.onDiscard = (states) => {
      // ditunda agar tidak mengganggu render/penyimpanan yang sedang berjalan di frame ini
      setTimeout(() => releaseBitmaps(states, [this.state, ...this.history.entries.map((e) => e.state)]), 1200);
    };
  }
  /** Acuan terakhir yang aman (saat dibuka atau disimpan). */
  saved = null;

  get dirty() {
    const { state, saved } = this;
    if (!state) return false;
    return !saved || state.layers !== saved.layers || state.width !== saved.width
      || state.height !== saved.height || this.name !== saved.name;
  }
  markSaved(state = this.state, name = this.name) {
    this.saved = { layers: state.layers, width: state.width, height: state.height, name };
  }
  markUnsaved() { this.saved = null; }
  /** Mengganti nama tanpa mengubah status "belum tersimpan" (mis. nama diganti dari manajer project). */
  rename(name, { persisted = false } = {}) {
    this.name = name;
    if (persisted && this.saved) this.saved = { ...this.saved, name };
    this.emit('meta');
  }

  load(name, state, label) {
    this.name = name;
    this.state = state;
    this.markSaved(state, name);
    this.history.reset(label, state);
    this.emit('change');
  }
  preview(state) { this.state = state; this.emit('preview'); }
  commit(label, state) {
    if (state === this.history.current.state) return;
    this.state = state;
    this.history.push(label, state);
    this.emit('change');
  }
  /** Perubahan tampilan (mis. target edit mask): tidak menjadi langkah Undo. */
  amend(patch) {
    this.state = { ...this.state, ...patch };
    this.history.amend(this.state);
    this.emit('change');
  }
  revert() { this.state = this.history.current.state; this.emit('change'); }
  select(id) {
    if (id === this.state.activeId) return;
    this.state = { ...this.state, activeId: id };
    this.history.amend(this.state);
    this.emit('change');
  }
  jump(index) {
    const state = this.history.jump(index);
    if (!state) return;
    this.state = state;
    this.emit('change');
  }
  undo() { this.jump(this.history.index - 1); }
  redo() { this.jump(this.history.index + 1); }
}
