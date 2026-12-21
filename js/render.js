/** Menggambar pohon layer ke sebuah context. Dipakai kanvas layar, gabung, dan ekspor. */
import { applyTransform } from './transform.js';
import { pixels, newCanvas } from './paint.js';
import { drawVector } from './shapes.js';
import { drawWarped } from './perspective.js';
import { adjustedSource, isAdjusted, renderAdjusted, effectiveValues } from './process.js';
import { hasEffects } from './effects.js';

/**
 * Sumber beresolusi asli sementara per layer (id -> bitmap/kanvas), dipasang hanya selama ekspor resolusi tinggi
 * (export.js). Kosong = semua layer memakai gambar kerja seperti biasa.
 */
let hiRes = null;
export const setHiRes = (map) => { hiRes = map; };

export function drawContent(ctx, layer) {
  // 'medium' cukup tajam saat memperkecil dan jauh lebih ringan di HP
  ctx.imageSmoothingQuality = ctx.getTransform().a < 1 ? 'medium' : 'high';
  applyTransform(ctx, layer);
  if (layer.type === 'image') {
    let source;
    const hi = hiRes?.get(layer.id);
    if (hi) source = isAdjusted(layer) ? renderAdjusted(hi, effectiveValues(layer), 1) : hi;
    else if (isAdjusted(layer)) {
      const m = ctx.getTransform();
      source = adjustedSource(layer, Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)));
    } else source = pixels(layer);
    ctx.drawImage(source, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
  } else if (layer.type === 'fill') {
    ctx.fillStyle = layer.color;
    ctx.fillRect(-layer.width / 2, -layer.height / 2, layer.width, layer.height);
  } else drawVector(ctx, layer);
}

/* Kanvas sementara dipakai ulang agar tidak dialokasikan setiap frame. Yang besar langsung dilepas. */
const pool = [];
const KEEP_AREA = 2048 * 2048;

function borrow(like) {
  const { width, height } = like.canvas;
  const canvas = pool.pop() || newCanvas(width, height);
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(like.getTransform());
  return ctx;
}

function release(ctx) {
  if (pool.length < 4 && ctx.canvas.width * ctx.canvas.height <= KEEP_AREA) pool.push(ctx.canvas);
  else ctx.canvas.width = ctx.canvas.height = 0;
}

/** Menempel kanvas seukuran target apa adanya (tanpa transform). */
function stamp(ctx, source, alpha = 1, mode = 'source-over') {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = mode;
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

const hasMask = (layer) => !!layer.mask && layer.mask.enabled !== false;

/**
 * Isi satu layer (tanpa opacity/blending) pada kanvas sementara.
 * live: pratinjau — goresan {buffer, mode, opacity}, goresan mask {maskStroke, reveal, opacity}, atau {quad}.
 */
function renderLeaf(like, layer, preview) {
  const out = borrow(like);
  out.save();
  if (preview?.quad) drawWarped(out, isAdjusted(layer) ? adjustedSource(layer) : pixels(layer), preview.quad);
  else if (layer.type !== 'empty') drawContent(out, layer);
  out.restore();
  if (preview?.buffer) {
    out.save();
    out.globalAlpha = preview.opacity;
    out.globalCompositeOperation = preview.mode;
    out.drawImage(preview.buffer, 0, 0);
    out.restore();
  }
  if (hasMask(layer)) {
    // alpha mask = bagian yang disembunyikan
    const hide = borrow(like);
    const { image, x, y, scale } = layer.mask;
    hide.save();
    applyTransform(hide, layer);
    hide.drawImage(image, x, y, image.width * scale, image.height * scale);
    hide.restore();
    if (preview?.maskStroke) {
      hide.globalAlpha = preview.opacity;
      hide.globalCompositeOperation = preview.reveal ? 'destination-out' : 'source-over';
      hide.drawImage(preview.maskStroke, 0, 0);
    }
    stamp(out, hide.canvas, 1, 'destination-out');
    release(hide);
  }
  return out;
}

/** Siluet isi berwarna rata. */
function silhouette(like, source, color) {
  const out = borrow(like);
  stamp(out, source);
  out.save();
  out.setTransform(1, 0, 0, 1, 0, 0);
  out.globalCompositeOperation = 'source-in';
  out.fillStyle = color;
  out.fillRect(0, 0, out.canvas.width, out.canvas.height);
  out.restore();
  return out;
}

/** Menyusun efek di sekitar isi layer. Mengembalikan context baru; isi lama dilepas. */
function withEffects(like, content, effects) {
  const { shadow, glow, outline, overlay } = effects;
  const m = like.getTransform();
  const scale = Math.hypot(m.a, m.b); // px dokumen -> px kanvas

  const body = borrow(like);
  if (outline) {
    const edge = silhouette(like, content.canvas, outline.color);
    const radius = outline.size * scale;
    body.save();
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const r = i % 2 ? radius : Math.max(radius / 2, radius - 1);
      body.setTransform(1, 0, 0, 1, Math.cos(a) * r, Math.sin(a) * r);
      body.drawImage(edge.canvas, 0, 0);
    }
    body.restore();
    release(edge);
  }
  stamp(body, content.canvas);
  if (overlay) {
    const tint = silhouette(like, content.canvas, overlay.color);
    stamp(body, tint.canvas, overlay.opacity / 100, 'source-atop');
    release(tint);
  }
  release(content);
  if (!shadow && !glow) return body;

  const out = borrow(like);
  const cast = (color, opacity, blur, dx, dy, times) => {
    const shape = silhouette(like, body.canvas, color);
    out.save();
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalAlpha = opacity / 100;
    if (blur) out.filter = `blur(${blur * scale}px)`;
    for (let i = 0; i < times; i++) out.drawImage(shape.canvas, dx * scale, dy * scale);
    out.restore();
    release(shape);
  };
  if (shadow) {
    const a = (shadow.angle * Math.PI) / 180;
    cast(shadow.color, shadow.opacity, shadow.size / 2, Math.cos(a) * shadow.distance, Math.sin(a) * shadow.distance, 1);
  }
  if (glow) cast(glow.color, glow.opacity, glow.size / 2, 0, 0, 3);
  stamp(out, body.canvas);
  release(body);
  return out;
}

function drawLeaf(ctx, layer, live) {
  const preview = live?.id === layer.id ? live : null;
  if (layer.type === 'empty' && !preview) return;
  if (!preview && !hasMask(layer) && !hasEffects(layer)) {
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    ctx.globalCompositeOperation = layer.blend;
    drawContent(ctx, layer);
    ctx.restore();
    return;
  }
  let out = renderLeaf(ctx, layer, preview);
  if (hasEffects(layer)) out = withEffects(ctx, out, layer.effects);
  stamp(ctx, out.canvas, layer.opacity, layer.blend);
  release(out);
}

/** Layer dasar beserta layer clipping di atasnya: yang di-clip hanya tampil di atas isi dasar. */
function drawClipped(ctx, base, clipped, live) {
  const previewOf = (l) => (live?.id === l.id ? live : null);
  let stack = renderLeaf(ctx, base, previewOf(base));
  const shape = borrow(ctx);
  stamp(shape, stack.canvas); // bentuk clipping = isi dasar, tanpa efek
  if (hasEffects(base)) stack = withEffects(ctx, stack, base.effects);
  for (const layer of clipped) {
    if (!layer.visible || (layer.type === 'empty' && !previewOf(layer))) continue;
    let out = renderLeaf(ctx, layer, previewOf(layer));
    if (hasEffects(layer)) out = withEffects(ctx, out, layer.effects);
    stamp(out, shape.canvas, 1, 'destination-in');
    stamp(stack, out.canvas, layer.opacity, layer.blend);
    release(out);
  }
  stamp(ctx, stack.canvas, base.opacity, base.blend);
  release(shape);
  release(stack);
}

/**
 * Grup Normal 100% bersifat pass-through (anak menyatu dengan layer di bawah).
 * Selain itu grup digambar dulu ke kanvas sementara, lalu ditempel sebagai satu kesatuan.
 */
export function drawLayers(ctx, layers, live) {
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const clipped = [];
    if (layer.type !== 'group') {
      while (layers[i + 1]?.clip && layers[i + 1].type !== 'group') clipped.push(layers[++i]);
    }
    if (!layer.visible) continue; // dasar tersembunyi menyembunyikan layer clipping-nya
    if (clipped.length) drawClipped(ctx, layer, clipped, live);
    else if (layer.type !== 'group') drawLeaf(ctx, layer, live);
    else if (layer.opacity === 1 && layer.blend === 'source-over') drawLayers(ctx, layer.children, live);
    else {
      const inner = borrow(ctx);
      drawLayers(inner, layer.children, live);
      stamp(ctx, inner.canvas, layer.opacity, layer.blend);
      release(inner);
    }
  }
}
