import { $, el, clamp } from '../utils.js';
import { LAYER_TYPES, getActive, isLocked, updateLayer } from '../layers.js';
import { FONTS, fitText } from '../shapes.js';
import { rasterizeLayer } from '../operations.js';
import { toast, openDialog, field } from '../ui.js';
import { EFFECTS } from '../effects.js';
import { flipDocument, resizeCanvas, resizeImage, rotateDocument } from '../docops.js';
import { editTextDialog } from '../tools/text.js';
import { customFonts, fontEvents } from '../fonts.js';
import { openFontManager } from '../fontdialog.js';
import { bindLayerColor, colorSlots, slotValue } from '../layercolor.js';

const MAX_DOC = 4096;

export function createPropertiesPanel({ store, startPerspective, backup }) {
  const root = $('#tab-props');

  function numberField(label, value, disabled, apply, min, max) {
    return el('label', { class: 'field' }, label, el('input', {
      type: 'number', value: String(Math.round(value)), disabled, inputmode: 'numeric', 'data-prop': label,
      onchange: (e) => {
        const n = Number(e.target.value);
        if (e.target.value === '' || !Number.isFinite(n)) { render(); return; }
        apply(clamp(n, min, max));
      },
    }));
  }

  /** rasterizeLayer mengganti seluruh bentuk layer; properti vektor lama dikosongkan. */
  const rasterized = (layer) => ({
    ...rasterizeLayer(layer), text: undefined, shape: undefined, color: undefined, fill: undefined, stroke: undefined,
  });

  /** Warna layer lewat jalur terpadu yang sama dengan toolbar (layercolor.js): satu sumber state, satu langkah Undo. */
  function colorField(label, layer, key, disabled) {
    const slot = colorSlots(layer).find((s) => s.key === key);
    const input = el('input', { type: 'color', value: slotValue(layer, slot), disabled, 'data-prop': label });
    // di Properti, isi/garis dinyalakan-dimatikan lewat tombol Isi/Garis tepi, jadi tanpa tombol "Tanpa warna"
    bindLayerColor(input, { store, id: layer.id, slot: { ...slot, nullable: false }, ui: { toast } });
    return el('label', { class: 'field' }, label, input);
  }

  function choiceField(label, list, value, disabled, apply) {
    const select = el('select', { disabled, 'data-prop': label, onchange: (e) => apply(e.target.value) },
      ...list.map(([v, name]) => el('option', { value: v }, name)));
    select.value = value;
    return el('label', { class: 'field' }, label, select);
  }

  const toggle = (label, on, disabled, onclick) =>
    el('button', { type: 'button', class: 'btn small', disabled, 'aria-pressed': String(on), onclick }, label);

  /** Font bawaan + font pengguna; font yang dipakai layer tetapi belum terpasang ditandai. */
  const fontList = (current) => {
    const custom = customFonts();
    const list = [...FONTS, ...custom.map((f) => [f, f])];
    if (!list.some(([v]) => v === current)) list.push([current, `${current} (tidak terpasang)`]);
    return list;
  };

  function textControls(layer, off, set) {
    const update = (changes) => set('Ubah teks', fitText({ ...layer, ...changes }));
    return [
      el('button', {
        type: 'button', class: 'btn small field', disabled: off,
        onclick: async () => { const value = await editTextDialog(layer.text); if (value) update({ text: value }); },
      }, 'Ubah isi teks'),
      el('div', { class: 'row' },
        choiceField('Font', fontList(layer.font), layer.font, off, (font) => update({ font })),
        numberField('Ukuran', layer.size, off, (size) => update({ size }), 4, 1000)),
      el('div', { class: 'row field' },
        toggle('Bold', layer.bold, off, () => update({ bold: !layer.bold })),
        toggle('Italic', layer.italic, off, () => update({ italic: !layer.italic }))),
      el('div', { class: 'row' },
        choiceField('Rata', [['left', 'Kiri'], ['center', 'Tengah'], ['right', 'Kanan']], layer.align, off, (align) => update({ align })),
        numberField('Jarak huruf', layer.letterSpacing, off, (letterSpacing) => update({ letterSpacing }), -20, 200)),
      colorField('Warna teks', layer, 'color', off),
      el('button', { type: 'button', class: 'btn small field', 'data-action-fonts': '', onclick: () => openFontManager() }, 'Tambah font dari perangkat…'),
      el('p', { class: 'note' }, 'Opacity teks diatur di tab Layer. Font tambahan tersimpan di browser ini; di perangkat lain teks memakai font cadangan.'),
    ];
  }

  function shapeControls(layer, off, set) {
    const line = layer.shape === 'line';
    return [
      !line && el('div', { class: 'row field' },
        toggle('Isi', !!layer.fill, off, () => set('Isi shape', { fill: layer.fill ? null : '#ff6b4a' })),
        toggle('Garis tepi', !!layer.stroke, off, () => set('Garis shape', { stroke: layer.stroke ? null : '#ffffff' }))),
      el('div', { class: 'row' },
        !line && layer.fill && colorField('Warna isi', layer, 'fill', off),
        layer.stroke && colorField('Warna garis', layer, 'stroke', off),
        layer.stroke && numberField('Tebal', layer.strokeWidth, off, (strokeWidth) => set('Tebal garis', { strokeWidth }), 1, 500)),
      layer.shape === 'polygon' && numberField('Jumlah sisi', layer.sides, off, (sides) => set('Sisi poligon', { sides: Math.round(sides) }), 3, 12),
      el('p', { class: 'note' }, 'Opacity shape diatur di tab Layer.'),
    ].filter(Boolean);
  }

  const button = (label, onclick, disabled) => el('button', { type: 'button', class: 'btn small', onclick, disabled }, label);

  /** Efek layer: tiap efek bisa dinyalakan, diwarnai, dan diatur. */
  function effectControls(layer, off) {
    const unit = Math.max(1, Math.max(store.state.width, store.state.height) / 1000);
    const write = (key, value) => {
      const effects = { ...getActive(store.state).effects, [key]: value };
      if (!value) delete effects[key];
      return updateLayer(store.state, layer.id, { effects: Object.keys(effects).length ? effects : undefined });
    };
    return [
      el('p', { class: 'section-title' }, 'Efek layer'),
      ...EFFECTS.flatMap(([key, name, defaults, sliders]) => {
        const value = layer.effects?.[key];
        const head = el('div', { class: 'effect-head' },
          toggle(name, !!value, off, () => {
            const scaled = { ...defaults };
            if (scaled.size !== undefined) scaled.size = Math.round(scaled.size * unit);
            if (scaled.distance !== undefined) scaled.distance = Math.round(scaled.distance * unit);
            store.commit(value ? `Hapus efek ${name}` : `Efek ${name}`, write(key, value ? null : scaled));
          }),
          value && el('input', {
            type: 'color', value: value.color, disabled: off, 'aria-label': `Warna ${name}`,
            oninput: (e) => store.preview(write(key, { ...getActive(store.state).effects[key], color: e.target.value })),
            onchange: () => store.commit(`Warna ${name}`, store.state),
          }));
        if (!value) return [head];
        return [head, ...sliders.map(([prop, label, min, max]) => {
          const limit = prop === 'size' || prop === 'distance' ? Math.round(max * unit) : max;
          const out = el('span', {}, String(value[prop]));
          return el('label', { class: 'adjust-item' }, label, out, el('input', {
            type: 'range', min: String(min), max: String(limit), value: String(value[prop]), disabled: off, 'aria-label': `${label} ${name}`,
            oninput: (e) => {
              out.textContent = e.target.value;
              store.preview(write(key, { ...getActive(store.state).effects[key], [prop]: Number(e.target.value) }));
            },
            onchange: () => store.commit(`${label} ${name}`, store.state),
          }));
        })];
      }),
    ];
  }

  async function sizeDialog(kind) {
    const doc = store.state;
    const input = (value) => el('input', { type: 'number', min: '1', max: String(MAX_DOC), value: String(value), required: true, inputmode: 'numeric' });
    const width = input(doc.width);
    const height = input(doc.height);
    const image = kind === 'image';
    if (image) {
      height.disabled = true;
      width.addEventListener('input', () => { height.value = String(Math.max(1, Math.round((Number(width.value) * doc.height) / doc.width))); });
    }
    const ok = await openDialog({
      title: image ? 'Ukuran gambar' : 'Ukuran kanvas',
      confirm: 'Terapkan',
      body: [el('div', { class: 'row' }, field('Lebar (px)', width), field('Tinggi (px)', height)),
        el('p', { class: 'note' }, image ? 'Seluruh isi diskalakan dengan perbandingan tetap.' : 'Isi tidak diskalakan; kanvas diperluas atau dipotong dari tengah.')],
    });
    if (!ok) return;
    const dim = (node) => clamp(Math.round(Number(node.value)) || 1, 1, MAX_DOC);
    const w = dim(width);
    // tinggi hasil skala juga tidak boleh melewati batas
    const next = image ? resizeImage(store.state, Math.min(w, Math.floor((MAX_DOC * doc.width) / doc.height))) : resizeCanvas(store.state, w, dim(height));
    if (next.width !== doc.width || next.height !== doc.height) store.commit(image ? 'Ukuran gambar' : 'Ukuran kanvas', next);
  }

  function documentControls() {
    return [
      el('p', { class: 'section-title' }, 'Dokumen'),
      el('div', { class: 'button-grid' },
        button('Ukuran gambar…', () => sizeDialog('image')),
        button('Ukuran kanvas…', () => sizeDialog('canvas')),
        button('Putar ↺ 90°', () => store.commit('Putar dokumen', rotateDocument(store.state, -1))),
        button('Putar ↻ 90°', () => store.commit('Putar dokumen', rotateDocument(store.state, 1))),
        button('Balik semua ↔', () => store.commit('Balik dokumen', flipDocument(store.state, 'x'))),
        button('Balik semua ↕', () => store.commit('Balik dokumen', flipDocument(store.state, 'y')))),
      el('div', { class: 'row field' }, button('Simpan file cadangan proyek', backup)),
    ];
  }

  function render() {
    const doc = store.state;
    const layer = getActive(doc);
    const info = el('p', { class: 'note' }, `Dokumen ${doc.width} × ${doc.height} px`);
    if (!layer) { root.replaceChildren(info, el('p', { class: 'note' }, 'Pilih layer untuk melihat propertinya.'), ...documentControls()); return; }

    const off = isLocked(doc, layer.id);
    const set = (label, changes) => store.commit(label, updateLayer(store.state, layer.id, changes));
    const parts = [info, el('p', { class: 'section-title' }, `Layer ${LAYER_TYPES[layer.type].toLowerCase()}: ${layer.name}`)];
    if (off) parts.push(el('p', { class: 'note' }, 'Layer terkunci. Buka kuncinya di tab Layer untuk mengubah.'));

    if (layer.type === 'group') {
      parts.push(el('p', { class: 'note' }, `Berisi ${layer.children.length} layer. Geser seluruh isi dengan alat Move selagi grup dipilih.`));
    } else if (layer.type === 'empty') {
      parts.push(el('p', { class: 'note' }, 'Layer ini belum berisi piksel. Pilih alat Brush untuk mulai melukis.'));
    } else {
      const scale = (v, axis) => (Math.sign(layer[axis]) || 1) * (v / 100);
      parts.push(
        el('div', { class: 'row' },
          numberField('X', layer.x, off, (x) => set('Ubah posisi', { x }), -20000, 20000),
          numberField('Y', layer.y, off, (y) => set('Ubah posisi', { y }), -20000, 20000)),
        el('div', { class: 'row' },
          numberField('Lebar %', Math.abs(layer.scaleX) * 100, off, (v) => set('Skala layer', { scaleX: scale(v, 'scaleX') }), 1, 1000),
          numberField('Tinggi %', Math.abs(layer.scaleY) * 100, off, (v) => set('Skala layer', { scaleY: scale(v, 'scaleY') }), 1, 1000),
          numberField('Rotasi °', layer.rotation, off, (rotation) => set('Rotasi layer', { rotation }), -360, 360)),
        el('div', { class: 'row field' },
          el('button', { type: 'button', class: 'btn small', disabled: off, onclick: () => set('Balik horizontal', { scaleX: -layer.scaleX }) }, 'Balik ↔'),
          el('button', { type: 'button', class: 'btn small', disabled: off, onclick: () => set('Balik vertikal', { scaleY: -layer.scaleY }) }, 'Balik ↕')),
        el('div', { class: 'row' },
          numberField('Skew X °', layer.skewX || 0, off, (skewX) => set('Skew layer', { skewX }), -60, 60),
          numberField('Skew Y °', layer.skewY || 0, off, (skewY) => set('Skew layer', { skewY }), -60, 60)),
        el('div', { class: 'row field' },
          layer.type === 'image'
            ? el('button', { type: 'button', class: 'btn small', disabled: off || !layer.visible, onclick: () => (layer.mask ? toast('Terapkan atau hapus mask dulu sebelum Perspective') : startPerspective(layer.id)) }, 'Perspective…')
            : el('button', { type: 'button', class: 'btn small', disabled: off, onclick: () => store.commit('Rasterisasi', updateLayer(store.state, layer.id, rasterized(layer))) }, 'Rasterisasi')),
        el('p', { class: 'note' }, 'X dan Y adalah titik tengah layer. Dengan alat Move, geser handle di canvas untuk skala dan rotasi.'));
    }
    if (layer.type === 'text') parts.push(...textControls(layer, off, set));
    if (layer.type === 'shape') parts.push(...shapeControls(layer, off, set));
    if (layer.type === 'fill') {
      parts.push(colorField('Warna isi', layer, 'color', off));
    }
    if (layer.type !== 'group' && layer.type !== 'empty') parts.push(...effectControls(layer, off));
    root.replaceChildren(...parts.filter(Boolean), ...documentControls());
  }

  fontEvents.addEventListener('change', () => { if (store.state) render(); });

  return { render };
}
