/**
 * Riwayat berbasis snapshot ringan (struktur dibagi, piksel tidak disalin).
 * Dibatasi dua hal: jumlah langkah, dan memori gambar yang HANYA dipegang oleh riwayat.
 */
import { allLayers } from './layers.js';

const MB = 1024 * 1024;
const lowMemory = (globalThis.navigator?.deviceMemory ?? 8) <= 4;

const bitmapsOf = (state) => allLayers(state.layers)
  .flatMap((l) => [l.bitmap, l.mask?.image, ...(l.strokes || []).map((s) => s.image)])
  .concat(state.selection?.mask)
  .filter(Boolean);

export class History {
  constructor(limit = 50, budget = (lowMemory ? 192 : 384) * MB) {
    this.limit = limit;
    this.budget = budget;
    this.entries = [];
    this.index = -1;
    this.trimmed = false; // true bila ada langkah dibuang karena memori
  }
  /** Dipanggil dengan daftar state yang dibuang (riwayat terpangkas, cabang Redo hilang, dokumen diganti). */
  onDiscard = null;
  reset(label, state) {
    const old = this.entries.map((e) => e.state);
    this.entries = [{ label, state }];
    this.index = 0;
    this.trimmed = false;
    if (old.length) this.onDiscard?.(old);
  }
  push(label, state) {
    const dropped = this.entries.slice(this.index + 1).map((e) => e.state);
    this.entries.length = this.index + 1;
    this.entries.push({ label, state });
    if (this.entries.length > this.limit) dropped.push(this.entries.shift().state);
    // selalu sisakan minimal satu langkah Undo
    while (this.entries.length > 2 && this.retainedBytes() > this.budget) {
      dropped.push(this.entries.shift().state);
      this.trimmed = true;
    }
    this.index = this.entries.length - 1;
    if (dropped.length) this.onDiscard?.(dropped);
  }
  /** Byte gambar (RGBA) yang tidak dipakai dokumen terbaru. */
  retainedBytes() {
    const live = new Set(bitmapsOf(this.entries.at(-1).state));
    const old = new Set();
    for (const { state } of this.entries) {
      for (const bitmap of bitmapsOf(state)) if (!live.has(bitmap)) old.add(bitmap);
    }
    return [...old].reduce((sum, b) => sum + b.width * b.height * 4, 0);
  }
  get current() { return this.entries[this.index]; }
  /** Memperbarui snapshot saat ini tanpa membuat langkah baru (mis. ganti layer aktif). */
  amend(state) { if (this.current) this.current.state = state; }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.entries.length - 1; }
  jump(index) {
    if (index < 0 || index >= this.entries.length) return null;
    this.index = index;
    return this.current.state;
  }
}
