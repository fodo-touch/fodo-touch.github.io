/**
 * Dua kanvas:
 *  - compose : seukuran dokumen, hanya digambar ulang bila layer berubah
 *  - view    : kanvas layar; zoom/pan hanya menyalin ulang compose
 */
import { clamp, Emitter } from './utils.js';
import { corners } from './transform.js';
import { selectionOutline } from './selection.js';
import { drawLayers } from './render.js';
import { contentBounds } from './merge.js';
import { locate, allLayers } from './layers.js';
import { modeConfig, reportFrame } from './perf.js';

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 32;

export class CanvasView extends Emitter {
  zoom = 1;
  panX = 0; // posisi pojok kiri-atas dokumen, dalam piksel CSS
  panY = 0;
  autoFit = true;
  showGrid = false;
  snap = true;
  showChecker = true;
  #frame = 0;
  #composed = null;
  #live = null;
  /** Lapisan tambahan milik alat aktif (handle, kotak crop, dll). */
  overlay = null;
  #size = { w: 0, h: 0, dpr: 1 };
  /** Pengaturan aplikasi (Mode Performa); diisi editor. */
  settings = {};
  #interactUntil = 0;
  #settle = 0;
  #slow = 1; // 1 = normal; <1 = komposit terasa berat, turunkan resolusi saat interaksi
  #prevLayers = null;
  #below = null; // { canvas, k, layers } komposit layer 0..k-1 yang tidak berubah selama interaksi

  constructor(canvas, store) {
    super();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.compose = document.createElement('canvas');
    this.composeCtx = this.compose.getContext('2d');
    this.checker = this.#makeChecker();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  #makeChecker() {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 16;
    const c = tile.getContext('2d');
    c.fillStyle = '#bfc1c6'; c.fillRect(0, 0, 16, 16);
    c.fillStyle = '#e4e5e8'; c.fillRect(0, 0, 8, 8); c.fillRect(8, 8, 8, 8);
    return this.ctx.createPattern(tile, 'repeat');
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const old = this.#size;
    this.#size = { w, h, dpr };
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.autoFit || !old.w) this.fit();
    else {
      this.panX += (w - old.w) / 2;
      this.panY += (h - old.h) / 2;
      this.requestRender();
    }
  }

  /** Pratinjau sementara pada satu layer (goresan kuas atau perspective). */
  setLive(live) { this.#live = live; if (live) this.bump(); this.refresh(); }

  get interacting() { return performance.now() < this.#interactUntil; }

  /**
   * Menandai bahwa pengguna sedang berinteraksi (geser/transformasi/slider/goresan): komposit memakai resolusi
   * lebih ringan. Sekitar 200 ms setelah interaksi terakhir, gambar dirender ulang dengan kualitas penuh.
   */
  bump() {
    this.#interactUntil = performance.now() + 220;
    clearTimeout(this.#settle);
    this.#settle = setTimeout(() => {
      this.#interactUntil = 0;
      this.#dropBelow();
      this.requestRender();
    }, 240);
  }

  #dropBelow() {
    if (this.#below) { this.#below.canvas.width = this.#below.canvas.height = 0; this.#below = null; }
  }

  /** Paksa komposit ulang. */
  refresh() { this.#composed = null; this.requestRender(); }

  toScreen(p) { return { x: this.panX + p.x * this.zoom, y: this.panY + p.y * this.zoom }; }

  requestRender() {
    if (!this.#frame) this.#frame = requestAnimationFrame(() => this.render());
  }

  fit() {
    const doc = this.store.state;
    const { w, h } = this.#size;
    if (!doc || !w) return;
    this.autoFit = true;
    this.zoom = clamp(Math.min((w - 32) / doc.width, (h - 120) / doc.height), MIN_ZOOM, MAX_ZOOM);
    this.#center();
  }

  actualSize() {
    this.autoFit = false;
    this.zoom = 1;
    this.#center();
  }

  #center() {
    const doc = this.store.state;
    this.panX = (this.#size.w - doc.width * this.zoom) / 2;
    this.panY = (this.#size.h - doc.height * this.zoom) / 2;
    this.emit('zoom', this.zoom);
    this.requestRender();
  }

  /** Zoom dengan titik (x, y) pada layar tetap di tempat. */
  zoomAt(factor, x = this.#size.w / 2, y = this.#size.h / 2) {
    const next = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const k = next / this.zoom;
    this.panX = x - (x - this.panX) * k;
    this.panY = y - (y - this.panY) * k;
    this.zoom = next;
    this.autoFit = false;
    this.emit('zoom', next);
    this.requestRender();
  }

  panBy(dx, dy) {
    this.panX += dx;
    this.panY += dy;
    this.autoFit = false;
    this.requestRender();
  }

  toLocal(event) {
    const r = this.canvas.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }

  toDoc(p) { return { x: (p.x - this.panX) / this.zoom, y: (p.y - this.panY) / this.zoom }; }

  /**
   * Skala komposit (1 = resolusi dokumen). Tiga pertimbangan:
   *  1. zoom: dokumen besar yang ditampilkan kecil tidak perlu dikomposit penuh
   *  2. batas diam per Mode Performa (Quality tanpa batas)
   *  3. saat interaksi: anggaran piksel lebih kecil agar geser/transformasi tetap lancar
   */
  #previewScale(doc) {
    const cfg = modeConfig(this.settings);
    const area = doc.width * doc.height;
    let scale = 1;
    if (area > 2e6) {
      const needed = this.zoom * this.#size.dpr;
      scale = [0.125, 0.25, 0.5].find((s) => s >= needed) || 1;
    }
    if (area * scale * scale > cfg.restArea) scale = Math.sqrt(cfg.restArea / area);
    if (this.interacting) {
      const adaptive = this.settings.performanceMode === 'quality' ? 1 : this.#slow;
      const budget = cfg.interactArea * adaptive;
      if (area * scale * scale > budget) scale = Math.max(0.125, Math.sqrt(budget / area));
    }
    return Math.round(scale * 1000) / 1000;
  }

  /** Indeks layer tingkat atas pertama yang berubah sejak komposit terakhir (jika layak di-cache di bawahnya). */
  #stableBelow(doc) {
    const layers = doc.layers;
    const prev = this.#prevLayers;
    const cached = this.#below;
    // cache lama masih berlaku bila semua layer di bawahnya tidak berubah
    if (cached && cached.k <= layers.length && cached.layers.every((l, i) => l === layers[i])) return cached.k;
    if (!prev) return 0;
    let i = 0;
    while (i < layers.length && i < prev.length && layers[i] === prev[i]) i++;
    if (i === 0 || i >= layers.length || layers[i].clip) return 0;
    // pratinjau langsung (kuas/perspective) hanya boleh menyentuh layer di atas batas
    const liveId = this.#live?.id;
    if (liveId && layers.slice(0, i).some((l) => l.id === liveId || allLayers(l.children || []).some((c) => c.id === liveId))) return 0;
    return i;
  }

  #composeLayers(doc) {
    const scale = this.#previewScale(doc);
    const width = Math.max(1, Math.round(doc.width * scale));
    const height = Math.max(1, Math.round(doc.height * scale));
    const sameSize = this.compose.width === width && this.compose.height === height;
    if (this.#composed === doc.layers && sameSize) return;
    if (!sameSize) { Object.assign(this.compose, { width, height }); this.#dropBelow(); }
    const t0 = performance.now();
    const ctx = this.composeCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const matrix = [width / doc.width, 0, 0, height / doc.height, 0, 0];
    ctx.setTransform(...matrix);
    // layer di bawah yang berubah tidak digambar ulang tiap frame interaksi (hanya bila cukup berat untuk bernilai)
    const heavy = doc.width * doc.height >= 1e6 && doc.layers.length >= 3;
    const k = this.interacting && heavy ? this.#stableBelow(doc) : 0;
    if (k > 0) {
      if (!this.#below || this.#below.k !== k || !this.#below.layers.every((l, i) => l === doc.layers[i])) {
        this.#dropBelow();
        const canvas = Object.assign(document.createElement('canvas'), { width, height });
        const bctx = canvas.getContext('2d');
        bctx.setTransform(...matrix);
        drawLayers(bctx, doc.layers.slice(0, k), null);
        this.#below = { canvas, k, layers: doc.layers.slice(0, k) };
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.#below.canvas, 0, 0);
      ctx.restore();
      drawLayers(ctx, doc.layers.slice(k), this.#live);
    } else {
      if (!this.interacting) this.#dropBelow();
      drawLayers(ctx, doc.layers, this.#live);
    }
    this.#composed = doc.layers;
    this.#prevLayers = doc.layers;
    const ms = performance.now() - t0;
    this.lastComposeMs = ms;
    if (this.interacting) {
      this.#slow = ms > 45 ? Math.max(0.25, this.#slow * 0.8) : ms < 14 ? Math.min(1, this.#slow * 1.08) : this.#slow;
      reportFrame(ms);
    }
  }

  /** Warna hasil gabungan pada koordinat dokumen, atau null bila transparan/di luar. */
  pickColor(point) {
    const doc = this.store.state;
    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return null;
    const probe = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    ctx.translate(-x, -y);
    drawLayers(ctx, doc.layers);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return a ? `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}` : null;
  }

  render() {
    this.#frame = 0;
    const doc = this.store.state;
    const { w, h, dpr } = this.#size;
    if (!doc || !w) return;
    this.#composeLayers(doc);

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // tepi dibulatkan ke piksel perangkat agar latar tidak mengintip di pinggir
    const snap = (v) => Math.round(v * dpr) / dpr;
    const x = snap(this.panX);
    const y = snap(this.panY);
    const dw = snap(this.panX + doc.width * this.zoom) - x;
    const dh = snap(this.panY + doc.height * this.zoom) - y;

    ctx.fillStyle = this.showChecker ? this.checker : '#232640';
    ctx.fillRect(x, y, dw, dh);
    ctx.imageSmoothingEnabled = this.zoom < 4;
    ctx.imageSmoothingQuality = modeConfig(this.settings).smoothing;
    ctx.drawImage(this.compose, x, y, dw, dh);
    if (this.showGrid) this.#drawGrid(x, y, dw, dh);
    this.#drawOutline(doc);
    this.#drawSelection(doc);
    ctx.save();
    this.overlay?.(ctx);
    ctx.restore();
  }

  #drawSelection(doc) {
    if (!doc.selection) return;
    const { ctx } = this;
    const path = new Path2D();
    path.addPath(selectionOutline(doc), new DOMMatrix([this.zoom, 0, 0, this.zoom, this.panX, this.panY]));
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#000';
    ctx.stroke(path);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#fff';
    ctx.stroke(path);
    ctx.setLineDash([]);
  }

  #drawGrid(x, y, dw, dh) {
    const step = ([10, 25, 50, 100, 250, 500, 1000].find((s) => s * this.zoom >= 28) || 1000) * this.zoom;
    const { ctx } = this;
    const { w, h } = this.#size;
    const top = Math.max(0, y);
    const bottom = Math.min(h, y + dh);
    const left = Math.max(0, x);
    const right = Math.min(w, x + dw);
    ctx.beginPath();
    for (let gx = x + step * Math.max(1, Math.ceil(-x / step)); gx < right; gx += step) {
      ctx.moveTo(gx, top); ctx.lineTo(gx, bottom);
    }
    for (let gy = y + step * Math.max(1, Math.ceil(-y / step)); gy < bottom; gy += step) {
      ctx.moveTo(left, gy); ctx.lineTo(right, gy);
    }
    ctx.strokeStyle = '#00000059';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  #drawOutline(doc) {
    const at = locate(doc, doc.activeId);
    if (!at || !at.layer.visible || at.parent?.visible === false) return;
    const { layer } = at;
    let points;
    if (['image', 'text', 'shape'].includes(layer.type)) points = corners(layer);
    else if (layer.type === 'group') {
      const box = contentBounds(layer.children);
      if (!box) return;
      points = [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]]
        .map(([x, y]) => ({ x, y }));
    } else return;
    const { ctx } = this;
    ctx.beginPath();
    points.forEach((p, i) => {
      ctx[i ? 'lineTo' : 'moveTo'](this.panX + p.x * this.zoom, this.panY + p.y * this.zoom);
    });
    ctx.closePath();
    ctx.strokeStyle = '#35B9FF';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
