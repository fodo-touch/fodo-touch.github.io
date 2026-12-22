/** Merangkai store, canvas, alat, dan panel menjadi editor. */
import { $, $$, el } from './utils.js';
import { icon } from './icons.js';
import { Store } from './store.js';
import { CanvasView } from './canvas.js';
import { TOOLS } from './tools.js';
import { perspective } from './tools/perspective.js';
import { pruneCache } from './paint.js';
import { editSelection, paintBlocker } from './operations.js';
import { attachGestures } from './gestures.js';
import { addLayer, allLayers, createDocument, createEmptyLayer, createImageLayer, createFillLayer, getActive, isProtected, removeLayer } from './layers.js';
import { prepareFiles } from './formats.js';
import { decodeImage, inspectImage, isSupported } from './import.js';
import { workingSide, needsOptimization, reportFrame } from './perf.js';
import { importLargeDialog } from './import-dialog.js';
import { withOriginal } from './source.js';
import { isPsdFile, psdToDocument, psdNotes } from './import-psd.js';
import { isPdfFile, importPdf } from './import-pdf.js';
import { toast, setupTabs } from './ui.js';
import { createLayersPanel } from './panels/layers.js';
import { createPropertiesPanel } from './panels/properties.js';
import { createHistoryPanel } from './panels/history.js';
import { createAdjustPanel } from './adjustments.js';
import { pruneAdjusted } from './process.js';
import { saveSettings } from './storage.js';
import { fontEvents } from './fonts.js';
import { createColorBar } from './colorbar.js';

export function createEditor({ settings, pickFiles, onStatus, onSave, onExport, onBackup }) {
  const store = new Store();
  const view = new CanvasView($('#view'), store);
  view.settings = settings;
  const colorInput = $('#color');
  const ui = { toast };
  let tool = TOOLS[0];

  const setColor = (color) => { colorInput.value = color; paintOptions(); };
  const colorBar = createColorBar({ store, ui });

  const panels = [
    createLayersPanel({ store, ui, addImages: pickFiles }),
    createPropertiesPanel({ store, startPerspective: (id) => startPerspective(id), backup: () => onBackup() }),
    createAdjustPanel({ store, view }),
    createHistoryPanel({ store }),
  ];
  setupTabs();

  /* ---------- Toolbar ---------- */
  const toolButtons = TOOLS.map((t) => {
    const label = t.phase ? `${t.label} (Fase ${t.phase})` : `${t.label} (${t.key.toUpperCase()})`;
    const button = el('button', {
      type: 'button', class: `icon-btn${t.phase ? ' later' : ''}`, title: label, 'aria-label': label,
      'data-tool': t.id, onclick: () => selectTool(t),
    });
    button.innerHTML = icon(t.icon);
    return button;
  });
  $('#tools').append(...toolButtons);

  const context = {
    store, view, ui, setColor,
    getColor: () => colorInput.value,
    refresh: () => { paintOptions(); view.requestRender(); },
    /** Keluar dari mode sementara (perspective). */
    finish: () => selectTool(TOOLS[0]),
  };

  function selectTool(next) {
    if (next.phase) { toast(`${next.label} tersedia di Fase ${next.phase}`); return; }
    tool.cancel?.(context);
    tool.deactivate?.(context);
    tool = next;
    toolButtons.forEach((b) => {
      const active = b.dataset.tool === tool.id;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    view.canvas.style.cursor = tool.cursor;
    if (store.state) tool.activate?.(context);
    paintOptions();
    view.requestRender();
  }

  // font baru terpasang/dihapus: gambar ulang teks dan segarkan opsi alat
  fontEvents.addEventListener('change', () => { view.requestRender(); paintOptions(); });

  function paintOptions() {
    const bar = $('#tool-options');
    const nodes = (store.state ? tool.options?.(context) || [] : []).filter(Boolean);
    const scroll = bar.scrollLeft;
    bar.replaceChildren(...nodes);
    bar.hidden = !nodes.length;
    bar.scrollLeft = scroll;
    colorBar.render(tool);
    syncHistoryButtons();
  }

  /** Alat (mis. Pen) boleh punya riwayat sendiri yang didahulukan dari riwayat dokumen. */
  function syncHistoryButtons() {
    if (!store.state) return;
    $('#undo').disabled = !(store.history.canUndo || tool.canHistory?.('undo'));
    $('#redo').disabled = !(store.history.canRedo || tool.canHistory?.('redo'));
  }
  function stepHistory(kind) {
    if (!tool.history?.(kind, context)) kind === 'undo' ? store.undo() : store.redo();
    syncHistoryButtons();
  }
  colorInput.addEventListener('input', paintOptions);
  view.overlay = (ctx) => tool.overlay?.(context, ctx);

  function startPerspective(layerId) {
    selectTool(perspective);
    perspective.start(context, layerId);
    $('#panel').classList.toggle('collapsed', matchMedia('(max-width: 760px) and (orientation: portrait), (max-width: 560px)').matches);
    paintOptions();
  }

  attachGestures(view, () => tool, context);

  /* ---------- Sinkronisasi tampilan ---------- */
  const nameInput = $('#project-name');
  store.on('preview', () => { view.bump(); view.requestRender(); colorBar.sync(); });
  let size = '';
  store.on('change', () => {
    const doc = store.state;
    if (tool === perspective) selectTool(TOOLS[0]);
    const alive = new Set(allLayers(doc.layers).map((l) => l.id));
    pruneCache(alive);
    pruneAdjusted(alive);
    if (size !== `${doc.width}x${doc.height}`) {
      size = `${doc.width}x${doc.height}`;
      view.fit();
    }
    tool.activate?.(context);
    paintOptions();
    view.requestRender();
    panels.forEach((p) => p.render());
    syncHistoryButtons();
    nameInput.value = store.name;
    onStatus();
  });
  view.on('zoom', (z) => { $('#zoom-label').textContent = `${Math.round(z * 100)}%`; });
  nameInput.addEventListener('change', () => {
    store.rename(nameInput.value.trim() || 'Tanpa judul');
    nameInput.value = store.name;
    onStatus();
  });
  // nama diganti dari tempat lain (mis. manajer proyek)
  store.on('meta', () => { nameInput.value = store.name; onStatus(); });

  $('#save').addEventListener('click', onSave);
  $('#export').addEventListener('click', onExport);
  $('#undo').addEventListener('click', () => stepHistory('undo'));
  $('#redo').addEventListener('click', () => stepHistory('redo'));
  const zoomActions = { in: () => view.zoomAt(1.25), out: () => view.zoomAt(0.8), fit: () => view.fit(), actual: () => view.actualSize() };
  $$('[data-zoom]').forEach((b) => b.addEventListener('click', zoomActions[b.dataset.zoom]));
  $('#grid-toggle').addEventListener('click', () => {
    settings.grid = !settings.grid;
    applySettings();
  });

  $('#snap-toggle').addEventListener('click', () => {
    settings.snap = !settings.snap;
    saveSettings(settings);
    applySettings();
  });

  function applySettings() {
    view.snap = settings.snap !== false;
    $('#snap-toggle').setAttribute('aria-pressed', String(view.snap));
    view.showGrid = settings.grid;
    view.showChecker = settings.checkerboard;
    $('#grid-toggle').setAttribute('aria-pressed', String(settings.grid));
    view.requestRender();
  }

  /* ---------- Pintasan keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if ($('#editor').hidden || $('#dialog').open || e.target.closest?.('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z') stepHistory(e.shiftKey ? 'redo' : 'undo');
      else if (key === 's') onSave();
      else if (key === 'e') onExport();
      else if (key === 'y') stepHistory('redo');
      else if (key === '0') view.fit();
      else if (key === '1') view.actualSize();
      else return;
      e.preventDefault();
      return;
    }
    const next = TOOLS.find((t) => t.key === key);
    if (next) selectTool(next);
    else if (key === '[' || key === ']') tool.resize?.(key === ']' ? 1.2 : 1 / 1.2, context);
    else if (key === 'enter' && !e.target.closest?.('button')) tool.commit?.(context);
    else if (key === 'escape') {
      if (tool === perspective) selectTool(TOOLS[0]);
      else if (store.state.selection) store.commit('Batal seleksi', { ...store.state, selection: null });
    }
    else if (key === '+' || key === '=') zoomActions.in();
    else if (key === '-') zoomActions.out();
    else if (key === 'delete' && store.state.selection) {
      const reason = paintBlocker(store.state);
      if (reason) toast(reason);
      else store.commit('Hapus isi seleksi', editSelection(store.state, '#000000', true));
    } else if (key === 'delete') {
      const layer = getActive(store.state);
      if (layer && !isProtected(store.state, layer.id)) store.commit('Hapus layer', removeLayer(store.state, layer.id));
    }
  });

  /* ---------- Dokumen ---------- */
  async function decodeAll(files) {
    const images = [];
    let failed = 0;
    let side = workingSide(settings);
    let asked = false;
    for (const file of files) {
      if (!isSupported(file)) { failed++; continue; }
      try {
        // dialog hanya untuk gambar yang benar-benar melewati batas; gambar kecil diimpor tanpa gangguan
        if (!asked && settings.importPrompt !== 'never') {
          const info = await inspectImage(file);
          if (info && needsOptimization(info.width, info.height, settings)) {
            asked = true;
            const left = files.filter((f) => f !== file && isSupported(f)).length;
            const choice = await importLargeDialog(info, settings, left);
            if (!choice) return [];
            side = choice.side;
            if (choice.remember) { settings.importPrompt = 'never'; saveSettings(settings); }
          }
        }
        images.push(await decodeImage(file, { side }));
      } catch { failed++; }
    }
    const resized = images.find((i) => i.resized);
    if (failed) toast(`${failed} file dilewati. Gunakan JPG, PNG, WebP, PSD, atau PDF yang tidak rusak.`);
    else if (resized) toast(`Gambar ${resized.original} dioptimalkan untuk editing. File asli tetap dipakai saat ekspor.`);
    return images;
  }

  function open(name, state, label) {
    selectTool(TOOLS[0]);
    view.autoFit = true;
    size = '';
    // ukuran kuas awal sebanding dengan dokumen
    const dab = Math.min(400, Math.max(4, Math.round(Math.max(state.width, state.height) / 40)));
    TOOLS.forEach((t) => { if (t.resize) t.size = dab; });
    store.load(name, state, label);
    view.fit();
  }

  applySettings();
  selectTool(tool);

  return {
    store,
    view,
    applySettings,
    openProject(name, state) { open(name, state, 'Buka proyek'); },
    newDocument(name, width, height, background) {
      let state = createDocument(width, height);
      if (background) state = addLayer(state, createFillLayer(state, background));
      state = addLayer(state, createEmptyLayer(state, 'Layer 1'));
      open(name, state, 'Proyek baru');
    },
    /** Dokumen baru seukuran gambar pertama; gambar lain jadi layer di atasnya. */
    async openImages(files) {
      files = await prepareFiles([...files], toast);
      if (!files.length) return false;
      const psd = files.find(isPsdFile);
      if (psd) {
        try {
          toast('Membaca PSD…');
          const { state, name, report } = await psdToDocument(psd);
          open(name, state, 'Buka PSD');
          const notes = psdNotes(report);
          toast(`PSD dibuka: ${report.layers} layer${files.length > 1 ? ' (file lain dilewati)' : ''}${notes.length ? `. Catatan: ${notes.join('; ')}` : ''}`);
          return true;
        } catch (error) { toast(error.message || 'PSD tidak bisa dibuka'); return false; }
      }
      const pdf = files.find(isPdfFile);
      if (pdf) {
        try {
          const result = await importPdf(pdf, workingSide(settings));
          if (!result) return false;
          const state = addLayer(createDocument(result.bitmap.width, result.bitmap.height), createImageLayer({ width: result.bitmap.width, height: result.bitmap.height }, result.bitmap, result.name));
          open(result.name, state, 'Buka PDF');
          return true;
        } catch (error) { toast(error.message || 'PDF tidak bisa dibuka'); return false; }
      }
      const images = await decodeAll(files);
      if (!images.length) return false;
      const first = images[0];
      let state = createDocument(first.bitmap.width, first.bitmap.height);
      for (const image of images) state = addLayer(state, withOriginal(createImageLayer(state, image.bitmap, image.name), image));
      open(first.name, state, 'Buka gambar');
      return true;
    },
    async addImages(files) {
      files = await prepareFiles([...files], toast);
      if (!files.length) return;
      if (files.some(isPsdFile)) { toast('PSD dibuka lewat "Buka Gambar" agar layer-nya tetap terpisah'); files = files.filter((f) => !isPsdFile(f)); }
      const pdfs = files.filter(isPdfFile);
      let added = store.state;
      let pdfCount = 0;
      for (const pdf of pdfs) {
        try {
          const result = await importPdf(pdf, workingSide(settings));
          if (result) { added = addLayer(added, createImageLayer(added, result.bitmap, result.name)); pdfCount++; }
        } catch (error) { toast(error.message || 'PDF tidak bisa dibuka'); }
      }
      if (pdfCount) store.commit(pdfCount > 1 ? `Tambah ${pdfCount} halaman PDF` : 'Tambah halaman PDF', added);
      files = files.filter((f) => !isPdfFile(f));
      if (!files.length) return;
      const images = await decodeAll(files);
      if (!images.length) return;
      let state = store.state;
      for (const image of images) state = addLayer(state, withOriginal(createImageLayer(state, image.bitmap, image.name), image));
      store.commit(images.length > 1 ? `Tambah ${images.length} gambar` : 'Tambah gambar', state);
    },
  };
}
