import { toSmart } from '../smart.js';
import { $, el } from '../utils.js';
import { icon } from '../icons.js';
import { pixels } from '../paint.js';
import {
  BLEND_MODES, LAYER_TYPES, addLayer, allLayers, canReorder, createEmptyLayer, duplicateLayer, getActive,
  groupLayer, isLocked, isProtected, locate, removeLayer, reorderLayer, ungroup, updateLayer,
} from '../layers.js';
import { applyMask, createMask, invertMask, maskEditing } from '../mask.js';
import { chip } from '../tools/controls.js';
import { hasEffects } from '../effects.js';
import { mergeDown, mergeDownBlocker, mergeVisible, mergeVisibleBlocker } from '../merge.js';

const thumbs = new WeakMap();
function thumbnail(layer) {
  const key = layer.strokes?.length ? layer.strokes : layer.bitmap;
  if (!thumbs.has(key)) {
    const bitmap = pixels(layer);
    const canvas = document.createElement('canvas');
    const k = 84 / Math.max(bitmap.width, bitmap.height);
    canvas.width = Math.max(1, Math.round(bitmap.width * k));
    canvas.height = Math.max(1, Math.round(bitmap.height * k));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    thumbs.set(key, canvas.toDataURL());
  }
  return thumbs.get(key);
}

const iconButton = (name, label, onclick, extra = {}) => {
  const button = el('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick, ...extra });
  button.innerHTML = icon(name);
  return button;
};

export function createLayersPanel({ store, ui, addImages }) {
  const root = $('#tab-layers');
  let renaming = null;

  const patch = (id, label, changes) => store.commit(label, updateLayer(store.state, id, changes));

  function controls(layer) {
    const off = !layer || isLocked(store.state, layer.id);
    const value = el('span', {}, `${Math.round((layer?.opacity ?? 1) * 100)}%`);
    const blend = el('select', {
      id: 'blend', disabled: off,
      onchange: (e) => patch(layer.id, 'Ubah blending mode', { blend: e.target.value }),
    }, ...BLEND_MODES.map(([v, name]) => el('option', { value: v }, name)));
    blend.value = layer?.blend ?? 'source-over';
    const opacity = el('input', {
      id: 'opacity', type: 'range', min: '0', max: '100', value: String(Math.round((layer?.opacity ?? 1) * 100)), disabled: off,
      oninput: (e) => {
        value.textContent = `${e.target.value}%`;
        store.preview(updateLayer(store.state, layer.id, { opacity: e.target.value / 100 }));
      },
      onchange: () => store.commit('Ubah opacity', store.state),
    });
    return el('div', { class: 'layer-controls' },
      el('label', { class: 'field' }, 'Blending', blend),
      el('label', { class: 'field' }, el('div', {}, 'Opacity ', value), opacity));
  }

  /** Baris mask dan clipping untuk satu layer (bukan grup). */
  function masking(layer) {
    if (!layer || layer.type === 'group') return '';
    const { state } = store;
    const off = isLocked(state, layer.id);
    const { siblings, index } = locate(state, layer.id);
    const below = siblings[index - 1];
    const { mask } = layer;
    const editing = maskEditing(state);
    const button = (text, run, props = {}) => chip(text, run, { disabled: off, ...props });
    const clip = button('Clipping', () => patch(layer.id, layer.clip ? 'Lepas clipping' : 'Clipping mask', { clip: !layer.clip }),
      { 'aria-pressed': String(!!layer.clip), disabled: off || (!layer.clip && (!below || below.type === 'group')) });
    if (!mask) {
      return el('div', { class: 'mask-row' },
        button(state.selection ? 'Mask dari seleksi' : 'Tambah mask', () => {
          const next = updateLayer(store.state, layer.id, { mask: createMask(store.state, layer) });
          // seleksi sudah menjadi mask; dilepas agar kuas mask tidak terbatasi
          store.commit('Tambah mask', { ...next, selection: null, maskTarget: layer.id });
          ui.toast('Mode edit mask: Penghapus menyembunyikan, Kuas menampilkan');
        }),
        clip);
    }
    return el('div', { class: 'mask-row' },
      button('Edit mask', () => {
        store.amend({ maskTarget: editing ? null : layer.id });
        if (!editing) ui.toast('Mode edit mask: Penghapus menyembunyikan, Kuas menampilkan');
      }, { 'aria-pressed': String(editing), disabled: off || mask.enabled === false }),
      button(mask.enabled === false ? 'Nyalakan' : 'Matikan', () => patch(layer.id,
        mask.enabled === false ? 'Nyalakan mask' : 'Matikan mask', { mask: { ...mask, enabled: mask.enabled === false } })),
      button('Balik mask', () => patch(layer.id, 'Balik mask', { mask: invertMask(mask) })),
      (layer.type === 'image' || layer.type === 'empty') && button('Terapkan', () => commitLayer('Terapkan mask', layer, applyMask(layer))),
      button('Hapus mask', () => patch(layer.id, 'Hapus mask', { mask: undefined })),
      clip);
  }

  const commitLayer = (label, layer, next) => store.commit(label, updateLayer(store.state, layer.id, next));

  function actions(layer) {
    const { state } = store;
    const isGroup = layer?.type === 'group';
    const nested = !!layer && !!locate(state, layer.id).parent;
    const count = (type) => allLayers(state.layers).filter((l) => (type === 'group') === (l.type === 'group')).length;
    const commit = (label, next) => store.commit(label, next);
    const kind = isGroup ? 'grup' : 'layer';
    const merge = (blocker, run) => {
      const reason = blocker(store.state);
      if (reason) { ui.toast(reason); return; }
      try {
        const result = run(store.state);
        commit(result.label, result.state);
        if (result.warning) ui.toast(result.warning);
        else if (store.history.trimmed) ui.toast('Langkah Undo terlama dibuang untuk menghemat memori');
      } catch {
        ui.toast('Gagal menggabungkan: memori perangkat tidak cukup');
      }
    };
    const mergeLabel = isGroup ? 'Gabungkan grup' : 'Gabungkan ke bawah';
    // tombol gabung tetap bisa diketuk saat tidak berlaku, agar alasannya terlihat
    const dim = (blocker) => ({ class: `icon-btn${blocker(state) ? ' later' : ''}` });
    return el('div', { class: 'layer-actions' },
      iconButton('plus', 'Layer kosong baru', () => commit('Layer baru',
        addLayer(store.state, createEmptyLayer(store.state, `Layer ${count('layer') + 1}`)))),
      iconButton('image', 'Tambah gambar sebagai layer', addImages),
      iconButton('copy', `Duplikat ${kind}`, () => commit(`Duplikat ${kind}`, duplicateLayer(store.state, layer.id)), { disabled: !layer }),
      el('button', { class: 'btn small', type: 'button', disabled: layer?.type !== 'image' || isProtected(state, layer.id), onclick: async () => {
        try {
          const { smart, ...plain } = layer;
          const next = smart ? { ...plain, smart: undefined } : await toSmart(layer);
          commit(smart ? 'Jadikan raster' : 'Konversi Smart Object', updateLayer(store.state, layer.id, next));
        } catch (error) { alert(error.message); }
      } }, layer?.smart ? 'Raster' : 'Smart Object'),
      iconButton('up', `Naikkan ${kind}`, () => commit(`Naikkan ${kind}`, reorderLayer(store.state, layer.id, 1)), { disabled: !layer || !canReorder(state, layer.id, 1) }),
      iconButton('down', `Turunkan ${kind}`, () => commit(`Turunkan ${kind}`, reorderLayer(store.state, layer.id, -1)), { disabled: !layer || !canReorder(state, layer.id, -1) }),
      iconButton('rename', `Ganti nama ${kind}`, () => { renaming = layer.id; render(); }, { disabled: !layer }),
      iconButton('trash', `Hapus ${kind}`, () => commit(`Hapus ${kind}`, removeLayer(store.state, layer.id)), { disabled: !layer || isProtected(state, layer.id) }),
      isGroup
        ? iconButton('ungroup', 'Bongkar grup', () => commit('Bongkar grup', ungroup(store.state, layer.id)), { disabled: layer.locked })
        : iconButton('group', 'Buat grup dari layer ini', () => commit('Buat grup',
          groupLayer(store.state, layer.id, `Grup ${count('group') + 1}`)), { disabled: !layer || nested }),
      iconButton('merge', mergeLabel, () => merge(mergeDownBlocker, mergeDown), dim(mergeDownBlocker)),
      iconButton('flatten', 'Gabungkan semua yang terlihat', () => merge(mergeVisibleBlocker, mergeVisible), dim(mergeVisibleBlocker)));
  }

  function nameCell(layer) {
    if (renaming !== layer.id) {
      return el('div', { class: 'layer-name', ondblclick: () => { renaming = layer.id; render(); } },
        layer.name, el('small', {}, [LAYER_TYPES[layer.type], layer.mask && (layer.mask.enabled === false ? 'mask mati' : 'mask'),
          layer.clip && '↳ clipping',
          (layer.adjust || layer.filter) && 'disesuaikan', hasEffects(layer) && 'efek'].filter(Boolean).join(' · ')));
    }
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      renaming = null;
      const name = input.value.trim();
      if (save && name && name !== layer.name) patch(layer.id, 'Ganti nama layer', { name });
      else render();
    };
    const input = el('input', {
      type: 'text', value: layer.name, maxlength: '60', 'aria-label': 'Nama layer',
      onclick: (e) => e.stopPropagation(),
      onblur: () => finish(true),
      onkeydown: (e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      },
    });
    queueMicrotask(() => { input.focus(); input.select(); });
    return input;
  }

  function row(layer, parent = null) {
    const isGroup = layer.type === 'group';
    const thumb = el('div', { class: 'thumb' });
    if (layer.type === 'image') thumb.append(el('img', { src: thumbnail(layer), alt: '' }));
    if (layer.type === 'text' || layer.type === 'shape') {
      thumb.className = 'thumb vector';
      thumb.insertAdjacentHTML('beforeend', icon(layer.type));
    }
    if (layer.type === 'fill') thumb.append(el('i', { style: `background:${layer.color}` }));
    const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
    const hidden = !layer.visible || parent?.visible === false;
    // buka/tutup grup hanya tampilan: tidak masuk riwayat
    const toggle = () => {
      store.preview(updateLayer(store.state, layer.id, { collapsed: !layer.collapsed }));
      store.history.amend(store.state);
      render();
    };
    if (isGroup) {
      thumb.className = 'thumb folder';
      thumb.append(iconButton(layer.collapsed ? 'closed' : 'open', layer.collapsed ? 'Buka isi grup' : 'Tutup isi grup',
        stop(toggle), { 'aria-expanded': String(!layer.collapsed) }));
    }
    return el('div', {
      class: `layer${layer.id === store.state.activeId ? ' active' : ''}${hidden ? ' hidden-layer' : ''}${parent ? ' child' : ''}`,
      'data-id': layer.id,
      onclick: () => store.select(layer.id),
    },
      iconButton(layer.visible ? 'eye' : 'eyeOff', layer.visible ? 'Sembunyikan' : 'Tampilkan',
        stop(() => patch(layer.id, layer.visible ? 'Sembunyikan layer' : 'Tampilkan layer', { visible: !layer.visible }))),
      thumb, nameCell(layer),
      iconButton(layer.locked ? 'lock' : 'unlock', layer.locked ? 'Buka kunci' : 'Kunci',
        stop(() => patch(layer.id, layer.locked ? 'Buka kunci layer' : 'Kunci layer', { locked: !layer.locked })),
        { 'aria-pressed': String(layer.locked) }));
  }

  /** Baris dari atas ke bawah; isi grup menjorok di bawah judul grupnya. */
  const rows = (layers) => [...layers].reverse().flatMap((layer) => [
    row(layer),
    ...(layer.children && !layer.collapsed ? [...layer.children].reverse().map((c) => row(c, layer)) : []),
  ]);

  function render() {
    const { state } = store;
    const active = getActive(state);
    root.replaceChildren(
      controls(active), masking(active), actions(active),
      ...rows(state.layers),
      active?.type === 'group' ? el('p', { class: 'note' }, 'Grup Normal 100% menyatu dengan layer di bawahnya. Opacity atau blending lain berlaku pada isi grup sebagai satu kesatuan.') : '',
      state.layers.length ? '' : el('p', { class: 'note' }, 'Belum ada layer. Tambahkan layer kosong atau gambar.'));
  }

  return { render };
}
