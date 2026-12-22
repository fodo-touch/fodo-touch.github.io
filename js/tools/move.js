/**
 * Move + Free Transform:
 *  - drag isi    : pindahkan (grup aktif digeser bersama seluruh isinya)
 *  - pojok/sisi  : skala (pojok proporsional kecuali "Bebas")
 *  - handle atas : rotasi (menempel tiap 15°)
 */
import { allLayers, getActive, getLayer, isLocked, isProtected, locate, updateLayer } from '../layers.js';
import { apply, boundsOf, corners, frameMatrix, toLayerPoint } from '../transform.js';
import { pixels } from '../paint.js';
import { drawLayers } from '../render.js';
import { chip, drawHandle, near } from './controls.js';
import { el } from '../utils.js';

let probe;
/** Mengenai layer gambar hanya bila piksel di titik itu tidak transparan. */
function hitTest(layer, point) {
  const local = toLayerPoint(layer, point);
  if (!local) return false;
  const masked = layer.mask && layer.mask.enabled !== false;
  if (layer.type !== 'image' && !masked) return true;
  probe ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  probe.setTransform(1, 0, 0, 1, 0, 0);
  probe.clearRect(0, 0, 1, 1);
  if (masked) {
    // bagian yang disembunyikan mask tidak bisa ditangkap
    probe.translate(-Math.floor(point.x), -Math.floor(point.y));
    drawLayers(probe, [{ ...layer, visible: true, opacity: 1, blend: 'source-over', clip: false }]);
    return probe.getImageData(0, 0, 1, 1).data[3] > 8;
  }
  const sx = Math.min(layer.width - 1, Math.floor(local.x));
  const sy = Math.min(layer.height - 1, Math.floor(local.y));
  probe.drawImage(pixels(layer), sx, sy, 1, 1, 0, 0, 1, 1);
  return probe.getImageData(0, 0, 1, 1).data[3] > 8;
}

/** Daftar layer yang tampil di titik itu, teratas dulu. */
const hitsAt = (state, point) => allLayers(state.layers)
  .filter((l) => l.type !== 'group' && l.type !== 'empty' && l.visible
    && locate(state, l.id).parent?.visible !== false && hitTest(l, point))
  .reverse();

const SIGNS = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];

/** Posisi handle di layar untuk layer aktif, atau null. */
function handles({ store, view }) {
  const layer = getActive(store.state);
  if (!layer || layer.type === 'group' || layer.type === 'empty' || !layer.visible || isLocked(store.state, layer.id)) return null;
  const c = corners(layer).map((p) => view.toScreen(p));
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const points = [...c, mid(c[0], c[1]), mid(c[1], c[2]), mid(c[2], c[3]), mid(c[3], c[0])];
  const top = points[4];
  const center = mid(c[0], c[2]);
  const len = Math.hypot(top.x - center.x, top.y - center.y) || 1;
  const rotate = { x: top.x + ((top.x - center.x) / len) * 28, y: top.y + ((top.y - center.y) / len) * 28 };
  return { layer, points, rotate, top, tiny: Math.hypot(c[0].x - c[2].x, c[0].y - c[2].y) < 60 };
}

function scaled(layer, [hx, hy], point, free) {
  const frame = frameMatrix(layer);
  const q = apply(frame.inverse(), point.x, point.y);
  const { width: w, height: h, scaleX: sx, scaleY: sy } = layer;
  const anchor = { x: (-hx * sx * w) / 2, y: (-hy * sy * h) / 2 };
  let nx = hx ? (q.x - anchor.x) / (hx * w) : sx;
  let ny = hy ? (q.y - anchor.y) / (hy * h) : sy;
  if (hx && hy && !free) {
    const vx = hx * sx * w;
    const vy = hy * sy * h;
    const k = ((q.x - anchor.x) * vx + (q.y - anchor.y) * vy) / (vx * vx + vy * vy);
    nx = sx * k;
    ny = sy * k;
  }
  const limit = (v, old) => (Math.abs(v) < 0.01 ? 0.01 * (Math.sign(old) || 1) : v);
  nx = limit(nx, sx);
  ny = limit(ny, sy);
  const center = apply(frame, hx ? anchor.x + (hx * nx * w) / 2 : 0, hy ? anchor.y + (hy * ny * h) / 2 : 0);
  return { scaleX: nx, scaleY: ny, x: center.x, y: center.y };
}

const scalePath = (path, kx, ky) => ({
  ...path,
  points: path.points.map((p) => ({ ...p, x: p.x * kx, y: p.y * ky, ox: p.ox * kx, oy: p.oy * ky, ix: p.ix * kx, iy: p.iy * ky })),
});

/**
 * Shape menyimpan ukuran asli agar tebal garis tidak ikut membesar. Path: skala dimasukkan ke titik-titiknya
 * sendiri, sehingga tetap berupa path yang bisa diedit titiknya.
 */
const settle = (l) => (l.type !== 'shape' ? l : {
  ...l,
  ...(l.shape === 'path' ? { path: scalePath(l.path, Math.abs(l.scaleX), Math.abs(l.scaleY)) } : {}),
  width: Math.max(1, l.width * Math.abs(l.scaleX)),
  height: Math.max(1, l.height * Math.abs(l.scaleY)),
  scaleX: Math.sign(l.scaleX),
  scaleY: Math.sign(l.scaleY),
});

const SNAP_PX = 8;
/**
 * Menempel ke kanvas: kiri/tengah/kanan kotak layer terhadap 0, W/2, W dan
 * atas/tengah/bawah terhadap 0, H/2, H. Tiap sumbu memilih selisih terkecil,
 * sehingga pojok, tengah-sisi dan tengah kanvas ikut tertangkap.
 */
export function snapBox(box, dx, dy, width, height, threshold, xs = [0, width / 2, width], ys = [0, height / 2, height]) {
  const best = (starts, targets, d) => {
    let pick = null;
    for (const s of starts) for (const t of targets) {
      const delta = t - (s + d);
      if (Math.abs(delta) <= threshold && (!pick || Math.abs(delta) < Math.abs(pick.delta))) pick = { delta, at: t };
    }
    return pick;
  };
  const sx = best([box.left, (box.left + box.right) / 2, box.right], xs, dx);
  const sy = best([box.top, (box.top + box.bottom) / 2, box.bottom], ys, dy);
  return { dx: dx + (sx ? sx.delta : 0), dy: dy + (sy ? sy.delta : 0), x: sx?.at ?? null, y: sy?.at ?? null };
}

/** Garis target: tepi/tengah kanvas serta tepi/tengah layer lain yang terlihat. */
function snapTargets(state, skip) {
  const xs = [0, state.width / 2, state.width];
  const ys = [0, state.height / 2, state.height];
  for (const l of allLayers(state.layers)) {
    if (skip.has(l.id) || l.type === 'group' || l.type === 'empty' || l.type === 'fill' || !l.visible
      || locate(state, l.id).parent?.visible === false) continue;
    const b = boundsOf(corners(l));
    xs.push(b.left, (b.left + b.right) / 2, b.right);
    ys.push(b.top, (b.top + b.bottom) / 2, b.bottom);
  }
  return { xs, ys };
}

const handlePoint = (layer, [hx, hy]) =>
  apply(frameMatrix(layer), (hx * layer.scaleX * layer.width) / 2, (hy * layer.scaleY * layer.height) / 2);

/**
 * Snapping saat resize. Sisi, atau pojok proporsional: semua titik bergerak sepanjang garis anchor→titik,
 * jadi cukup mencari satu rasio r. Pojok "Bebas": handle sama dengan pointer, tiap sumbu ditempel terpisah.
 */
export function snapScale(layer, sign, point, free, { xs, ys }, threshold) {
  const [hx, hy] = sign;
  const next = { ...layer, ...scaled(layer, sign, point, free) };
  const handle = handlePoint(next, sign);
  if (hx && hy && free) {
    const near1 = (v, list) => list.reduce((p, t) => (Math.abs(t - v) <= threshold && (p === null || Math.abs(t - v) < Math.abs(p - v)) ? t : p), null);
    const x = near1(handle.x, xs);
    const y = near1(handle.y, ys);
    return { point: { x: x ?? handle.x, y: y ?? handle.y }, x, y };
  }
  const anchor = handlePoint(layer, [-hx, -hy]);
  const moving = hx && hy ? [...corners(next), { x: next.x, y: next.y }] : [handle];
  let best = null;
  for (const p of moving) for (const [axis, list] of [['x', xs], ['y', ys]]) {
    const span = p[axis] - anchor[axis];
    if (Math.abs(span) < 0.5) continue;
    for (const t of list) {
      const gap = Math.abs(t - p[axis]);
      const r = (t - anchor[axis]) / span;
      // jarak yang ditempuh handle juga dibatasi agar tidak melompat pada sudut rotasi landai
      const jump = Math.abs(r - 1) * Math.hypot(handle.x - anchor.x, handle.y - anchor.y);
      if (r > 0.02 && gap <= threshold && jump <= threshold * 2 && (!best || gap < best.gap)) best = { gap, r, axis, t };
    }
  }
  if (!best) return { point: handle, x: null, y: null };
  return {
    point: { x: anchor.x + best.r * (handle.x - anchor.x), y: anchor.y + best.r * (handle.y - anchor.y) },
    x: best.axis === 'x' ? best.t : null,
    y: best.axis === 'y' ? best.t : null,
  };
}

const AUTO_KEY = 'fodo-touch:auto-select';
const loadAuto = () => { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch { return true; } };
const saveAuto = (on) => { try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* penyimpanan diblokir */ } };

export const move = {
  free: false,
  /** Auto pilih layer: ketuk layer mana pun untuk memilih sekaligus menggesernya. */
  autoSelect: loadAuto(),
  drag: null,
  guides: null,

  down(context, e) {
    const { store, ui } = context;
    const h = handles(context);
    if (h) {
      if (near(e.screen, h.rotate)) {
        const angle = Math.atan2(e.doc.y - h.layer.y, e.doc.x - h.layer.x);
        this.drag = { mode: 'rotate', layer: h.layer, angle };
        return;
      }
      // pada layer yang sangat kecil hanya pojok kanan-bawah, agar isi tetap bisa digeser
      const index = h.points.findIndex((p, i) => (!h.tiny || i === 2) && near(e.screen, p));
      if (index >= 0) { const at = handlePoint(h.layer, SIGNS[index]);
        this.drag = { mode: 'scale', layer: h.layer, sign: SIGNS[index], grab: { x: at.x - e.doc.x, y: at.y - e.doc.y }, targets: snapTargets(store.state, new Set([h.layer.id])) };
        return;
      }
    }
    const { state } = store;
    const { width, height } = state;
    // di luar kanvas: lepas pilihan dan geser layar (mode tangan)
    if (e.doc.x < 0 || e.doc.y < 0 || e.doc.x > width || e.doc.y > height) {
      if (state.activeId) store.select(null);
      this.drag = { mode: 'pan' };
      return;
    }
    const hits = hitsAt(state, e.doc);
    const active = getActive(state);
    let target;
    if (this.autoSelect) {
      target = hits.find((l) => l.id === active?.id) || hits.find((l) => l.type !== 'fill');
      if (active?.type === 'group' && hits.some((hit) => active.children.some((c) => c.id === hit.id))) target = active;
    } else if (active && active.type !== 'empty' && active.visible) target = active;
    if (!target) { this.drag = { mode: 'pan' }; return; }
    if (target.id !== active?.id) store.select(target.id);
    if (isProtected(store.state, target.id)) {
      ui.toast(target.children && !isLocked(store.state, target.id) ? 'Grup berisi layer terkunci' : 'Layer terkunci');
      return;
    }
    const items = (target.children || [target]).map(({ id, x, y }) => ({ id, x, y }));
    const flat = allLayers(target.children || [target]).filter((l) => l.type !== 'group' && l.type !== 'empty');
    const pts = flat.flatMap((l) => corners(l));
    const box = pts.length ? boundsOf(pts) : null;
    this.drag = { mode: 'move', items, start: e.doc, group: !!target.children, box, targets: snapTargets(state, new Set([target.id, ...flat.map((l) => l.id)])) };
  },

  move({ store, view }, e) {
    const d = this.drag;
    if (!d || !e.moved) return;
    if (d.mode === 'pan') view.panBy(e.dx, e.dy);
    else if (d.mode === 'move') {
      let dx = Math.round(e.doc.x - d.start.x);
      let dy = Math.round(e.doc.y - d.start.y);
      this.guides = null;
      if (view.snap && d.box && !e.alt) {
        const s = snapBox(d.box, dx, dy, store.state.width, store.state.height, SNAP_PX / view.zoom, d.targets.xs, d.targets.ys);
        dx = Math.round(s.dx); dy = Math.round(s.dy);
        if (s.x !== null || s.y !== null) this.guides = { x: s.x, y: s.y };
      }
      view.requestRender();
      store.preview(d.items.reduce((s, i) => updateLayer(s, i.id, { x: i.x + dx, y: i.y + dy }), store.state));
    } else if (d.mode === 'scale') {
      let point = { x: e.doc.x + d.grab.x, y: e.doc.y + d.grab.y };
      this.guides = null;
      if (view.snap && !e.alt) {
        const s = snapScale(d.layer, d.sign, point, this.free, d.targets, SNAP_PX / view.zoom);
        point = s.point;
        if (s.x !== null || s.y !== null) this.guides = { x: s.x, y: s.y };
      }
      view.requestRender();
      store.preview(updateLayer(store.state, d.layer.id, settle({ ...d.layer, ...scaled(d.layer, d.sign, point, this.free) })));
    } else {
      const now = Math.atan2(e.doc.y - d.layer.y, e.doc.x - d.layer.x);
      let rotation = d.layer.rotation + ((now - d.angle) * 180) / Math.PI;
      const snap = Math.round(rotation / 15) * 15;
      if (Math.abs(rotation - snap) < 3) rotation = snap;
      rotation = Math.round(((((rotation + 180) % 360) + 360) % 360) - 180);
      store.preview(updateLayer(store.state, d.layer.id, { rotation }));
    }
  },

  up({ store }, e) {
    const d = this.drag;
    this.drag = null;
    this.guides = null;
    if (!d || !e.moved || d.mode === 'pan') return;
    if (d.mode === 'move') {
      const layer = getLayer(store.state, d.items[0]?.id);
      if (layer && (layer.x !== d.items[0].x || layer.y !== d.items[0].y)) {
        store.commit(d.group ? 'Pindahkan grup' : 'Pindahkan layer', store.state);
      } else store.revert();
    } else store.commit(d.mode === 'scale' ? 'Skala layer' : 'Rotasi layer', store.state);
  },

  cancel({ store }) {
    if (this.drag && this.drag.mode !== 'pan') store.revert();
    this.drag = null;
    this.guides = null;
  },

  overlay(context, ctx) {
    this.drawGuides(context, ctx);
    const h = handles(context);
    if (!h) return;
    ctx.beginPath();
    ctx.moveTo(h.top.x, h.top.y);
    ctx.lineTo(h.rotate.x, h.rotate.y);
    ctx.strokeStyle = '#ff6b4a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    h.points.forEach((p, i) => { if (!h.tiny || i === 2) drawHandle(ctx, p); });
    drawHandle(ctx, h.rotate, true);
  },

  /** Garis bantu hijau-kebiruan saat menempel ke tepi/tengah kanvas. */
  drawGuides({ store, view }, ctx) {
    const g = this.guides;
    if (!g || !['move', 'scale'].includes(this.drag?.mode)) return;
    const { width, height } = store.state;
    ctx.save();
    ctx.strokeStyle = '#35B9FF';
    ctx.fillStyle = '#35B9FF';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    const line = (a, b) => { const p = view.toScreen(a); const q = view.toScreen(b); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); };
    if (g.x !== null) line({ x: g.x, y: 0 }, { x: g.x, y: height });
    if (g.y !== null) line({ x: 0, y: g.y }, { x: width, y: g.y });
    ctx.setLineDash([]);
    if (g.x !== null && g.y !== null) { const p = view.toScreen({ x: g.x, y: g.y }); ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },

  options(context) {
    const auto = chip('Auto pilih', () => {
      this.autoSelect = !this.autoSelect;
      saveAuto(this.autoSelect);
      context.ui.toast(this.autoSelect ? 'Auto pilih aktif' : 'Auto pilih mati: yang digeser hanya layer terpilih');
      context.refresh();
    }, { 'aria-pressed': String(this.autoSelect), 'data-auto-select': '' });
    if (!handles(context)) return [auto];
    return [
      auto,
      el('span', { class: 'hint' }, 'Pojok'),
      chip('Proporsional', () => { this.free = false; context.refresh(); }, { 'aria-pressed': String(!this.free) }),
      chip('Bebas', () => { this.free = true; context.refresh(); }, { 'aria-pressed': String(this.free) }),
    ];
  },
};
