/** Titik masuk: layar beranda, navigasi, file picker, drag & drop, pengaturan. */
import { $, $$, el, clamp, formatBytes } from './utils.js';
import { hydrateIcons } from './icons.js';
import { createEditor } from './editor.js';
import { openDialog, field, toast } from './ui.js';
import { installColorPicker } from './colorpicker.js';
import { loadSavedFonts } from './fonts.js';
import { loadSettings, saveSettings, listDrafts, deleteDraft, resetStorage } from './storage.js';
import { createDraft } from './draft.js';
import { createBackup, readBackup } from './backup.js';
import { unpackState } from './serialize.js';
import { deliverFile } from './download.js';
import { createProjects } from './projects.js';
import { exportDialog } from './export.js';
import { icon } from './icons.js';
import { openStorageManager, exportLocationControl } from './storage-ui.js';
import { MODES, deviceProfile, effectiveMode, workingSide } from './perf.js';

const PRESETS = [
  ['Instagram Portrait', 1080, 1440],
  ['Square Post', 1080, 1080],
  ['Instagram Story', 1080, 1920],
  ['YouTube Thumbnail', 1280, 720],
  ['Wallpaper Desktop', 1920, 1080],
  ['Wallpaper Ponsel', 1080, 2400],
];
const MAX_DOC = 4096;

hydrateIcons();
const settings = loadSettings();
const fileInput = $('#file-input');
let fileMode = 'open';
let hasDocument = false;

const pickFiles = (mode) => { fileMode = mode; fileInput.value = ''; fileInput.click(); };
let projects;
const editor = createEditor({
  settings,
  pickFiles: () => pickFiles('add'),
  onStatus: () => paintStatus(),
  onSave: () => projects.save(),
  onExport: () => exportDialog(editor.store.state, editor.store.name, settings),
  onBackup: () => saveBackup(),
});
const draft = createDraft(editor.store);
projects = createProjects({
  editor,
  settings,
  onChange: () => { paintStatus(); if (!$('#home').hidden) paintScreen('home'); },
  onSaved: () => draft.flush(),
});

/** Titik pada tombol Simpan = ada yang belum tersimpan. */
function paintStatus() {
  $('#save').classList.toggle('unsaved', !!projects?.unsaved());
}

/* ---------- Navigasi (tombol Back Android kembali ke beranda) ---------- */
function paintScreen(name) {
  $('#home').hidden = name !== 'home';
  $('#editor').hidden = name !== 'editor';
  const resume = $('#resume');
  resume.hidden = !hasDocument;
  if (hasDocument) {
    const { width, height } = editor.store.state;
    resume.replaceChildren(el('div', {}, el('b', {}, `Lanjutkan “${editor.store.name}”`),
      el('div', {}, `${width} × ${height} px · ${projects.unsaved() ? 'belum disimpan' : 'tersimpan'}`)));
  }
  if (name === 'home') { paintRecent(); draft.flush().then(paintDrafts); }
}

/* ---------- Draf otomatis ---------- */
let currentDraft = null;
async function paintDrafts() {
  let drafts = [];
  try { drafts = await listDrafts(); } catch { /* penyimpanan tidak tersedia */ }
  // dokumen yang masih terbuka sudah ditawarkan lewat tombol "Lanjutkan"
  if (hasDocument) drafts = drafts.filter((d) => d.id !== currentDraft);
  $('#drafts').replaceChildren(...drafts.map((d) => el('div', { class: 'draft' },
    el('div', {}, el('b', {}, `Draf “${d.name}” belum disimpan`),
      el('small', {}, new Date(d.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }))),
    el('button', { type: 'button', class: 'btn small primary', onclick: () => restoreDraft(d) }, 'Pulihkan'),
    el('button', {
      type: 'button', class: 'btn small',
      onclick: async () => {
        const ok = await openDialog({ title: 'Buang draf?', body: el('p', {}, 'Perubahan di draf ini tidak bisa dikembalikan.'), confirm: 'Buang' });
        if (ok) { await deleteDraft(d.id); paintDrafts(); }
      },
    }, 'Buang'))));
}

/** Membuka dokumen hasil pemulihan draf atau cadangan: dianggap proyek baru yang belum disimpan. */
function openUnsaved(name, state, draftId) {
  editor.openProject(name, state);
  projects.detach();
  startDraft(draftId);
  editor.store.markUnsaved();
  showEditor();
  paintStatus();
  requestAnimationFrame(() => editor.view.fit());
}

function startDraft(id) {
  draft.begin(id);
  currentDraft = draft.id;
}

async function restoreDraft(record) {
  if (!(await confirmReplace())) return;
  try { openUnsaved(record.name, await unpackState(record.state), record.id); }
  catch { toast('Draf tidak bisa dipulihkan'); }
}

/* ---------- File cadangan ---------- */
async function saveBackup() {
  const name = editor.store.name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'proyek';
  try {
    toast('Menyiapkan cadangan…');
    const blob = await createBackup(editor.store.state, editor.store.name);
    const ok = await openDialog({
      title: 'File cadangan siap', confirm: 'Unduh', cancel: 'Tutup',
      body: el('p', {}, `${name}.fodo.json · ${(blob.size / 1048576).toFixed(1)} MB`),
    });
    if (ok) await deliverFile(blob, `${name}.fodo.json`);
  } catch { toast('Gagal membuat cadangan'); }
}

async function openBackup(file) {
  if (!file || !(await confirmReplace())) return;
  try {
    const { name, state } = await readBackup(file);
    openUnsaved(name, state);
  } catch { toast('File cadangan tidak valid atau rusak'); }
}

/* ---------- Proyek Terakhir ---------- */
let recentRun = 0;
async function paintRecent(attempt = 0) {
  const run = ++recentRun;
  const note = $('#recent-note');
  if (!attempt) { note.hidden = false; note.classList.remove('plain'); note.textContent = 'Memuat proyek…'; }
  let list;
  try { list = await projects.list(); }
  catch {
    if (run !== recentRun) return;
    if (attempt < 2) { // gagal sesaat: buka koneksi penyimpanan baru lalu coba lagi tanpa perlu refresh halaman
      resetStorage();
      setTimeout(() => { if (run === recentRun) paintRecent(attempt + 1); }, 800 * (attempt + 1));
      return;
    }
    note.hidden = false;
    note.classList.remove('plain');
    note.replaceChildren('Proyek tersimpan belum bisa dimuat (penyimpanan browser tidak menjawab, atau mode privat). ',
      el('button', { type: 'button', class: 'btn small', 'data-action-retry': '', onclick: () => paintRecent() }, 'Coba lagi'));
    return;
  }
  if (run !== recentRun) return;
  note.hidden = false;
  note.textContent = list.length
    ? 'Proyek disimpan di perangkat ini, lengkap dengan layer yang masih bisa diedit. Menghapus data browser juga menghapus proyek.'
    : 'Belum ada proyek tersimpan. Proyek disimpan otomatis setelah diedit, atau tekan tombol Simpan di editor.';
  note.classList.toggle('plain', !!list.length);
  $('#recent').replaceChildren(...list.map(projectCard));
}

function projectCard(meta) {
  const remove = el('button', { type: 'button', class: 'icon-btn', 'aria-label': `Hapus proyek ${meta.name}`, onclick: () => removeProject(meta) });
  remove.innerHTML = icon('trash');
  const date = new Date(meta.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  return el('div', { class: 'project' },
    el('button', { type: 'button', class: 'project-open', onclick: () => openProject(meta) },
      el('span', { class: 'project-thumb' }, el('img', { src: meta.thumb, alt: '' })),
      el('span', { class: 'project-info' }, el('b', {}, meta.name), el('small', {}, `${meta.width} × ${meta.height}${Number.isFinite(meta.bytes) ? ` · ${formatBytes(meta.bytes)}` : ''}`), el('small', {}, date))),
    remove);
}

async function openProject(meta) {
  if (hasDocument && projects.currentId === meta.id) { showEditor(); return; }
  if (!(await confirmReplace())) return;
  if (await projects.open(meta)) { startDraft(); showEditor(); requestAnimationFrame(() => editor.view.fit()); }
}

async function removeProject(meta) {
  const ok = await openDialog({ title: 'Hapus proyek?', body: el('p', {}, `“${meta.name}” akan dihapus permanen dari perangkat ini.`), confirm: 'Hapus' });
  if (!ok) return;
  try { await projects.remove(meta.id); }
  catch { toast('Gagal menghapus proyek'); }
}

/* History API bisa ditolak di dalam iframe; navigasi tetap jalan tanpanya. */
function navigate(method, screen) {
  try { history[method]({ screen }, ''); } catch { /* abaikan */ }
}

function showEditor() {
  hasDocument = true;
  if (history.state?.screen !== 'editor') navigate('pushState', 'editor');
  paintScreen('editor');
}

function showHome() {
  if (history.state?.screen === 'editor') history.back();
  else paintScreen('home');
}

navigate('replaceState', 'home');
window.addEventListener('popstate', (e) => {
  $('#dialog').close();
  paintScreen(e.state?.screen === 'editor' && hasDocument ? 'editor' : 'home');
});
window.addEventListener('beforeunload', (e) => {
  if (hasDocument && editor.store.dirty) e.preventDefault();
});

/* ---------- Proyek ---------- */
/** true bila boleh mengganti dokumen yang sedang terbuka. */
async function confirmReplace() {
  if (!hasDocument || !editor.store.dirty) return true;
  const answer = await openDialog({
    title: 'Perubahan belum disimpan',
    body: el('p', {}, `Simpan dulu “${editor.store.name}” sebelum membuka yang lain?`),
    confirm: 'Simpan',
    extra: 'Buang',
  });
  if (answer === 'extra') { await draft.discard(); return true; }
  return answer ? projects.save() : false;
}

async function handleFiles(files, mode) {
  if (!files.length) return;
  if (mode === 'add' && hasDocument) { await editor.addImages(files); return; }
  if (!(await confirmReplace())) return;
  // layar editor ditampilkan setelah dekode berhasil
  if (await editor.openImages(files)) { projects.detach(); startDraft(); showEditor(); requestAnimationFrame(() => editor.view.fit()); }
}

async function createProject(name, width, height, background) {
  if (!(await confirmReplace())) return;
  editor.newDocument(name, width, height, background);
  projects.detach();
  startDraft();
  showEditor();
}

async function newProjectDialog(selected = 0) {
  const preset = el('select', { name: 'preset' },
    ...PRESETS.map(([n, w, h], i) => el('option', { value: String(i) }, `${n} (${w}×${h})`)),
    el('option', { value: 'custom' }, 'Ukuran kustom'));
  const size = (name) => el('input', { name, type: 'number', min: '1', max: String(MAX_DOC), required: true, inputmode: 'numeric' });
  const width = size('width');
  const height = size('height');
  const name = el('input', { type: 'text', name: 'name', maxlength: '60', value: 'Proyek baru' });
  const background = el('select', { name: 'background' },
    el('option', { value: '#ffffff' }, 'Putih'), el('option', { value: '#000000' }, 'Hitam'), el('option', { value: '' }, 'Transparan'));
  const sync = () => {
    const p = PRESETS[preset.value];
    if (p) { width.value = p[1]; height.value = p[2]; }
  };
  preset.value = String(selected);
  if (selected === 'custom') { width.value = 1000; height.value = 1000; } else sync();
  preset.addEventListener('change', sync);
  [width, height].forEach((i) => i.addEventListener('input', () => { preset.value = 'custom'; }));

  const ok = await openDialog({
    title: 'Proyek baru',
    confirm: 'Buat',
    body: [field('Nama', name), field('Preset', preset),
      el('div', { class: 'row' }, field('Lebar (px)', width), field('Tinggi (px)', height)),
      field('Latar', background)],
  });
  if (!ok) return;
  const dim = (input) => clamp(Math.round(Number(input.value)) || 1, 1, MAX_DOC);
  createProject(name.value.trim() || 'Proyek baru', dim(width), dim(height), background.value);
}

async function storageDialog() {
  const result = await openStorageManager({ projects, settings, saveSettings, currentId: projects.currentId });
  if (result === 'new') newProjectDialog();
  else if (result?.open) openProject(result.open);
}

async function settingsDialog() {
  const mode = el('select', { 'data-setting': 'performance-mode' }, ...Object.entries(MODES).map(([v, m]) => el('option', { value: v }, m.label)));
  mode.value = settings.performanceMode || 'auto';
  const modeHint = el('p', { class: 'note', 'data-setting-hint': '' });
  const paintHint = () => {
    const actual = effectiveMode({ ...settings, performanceMode: mode.value });
    const p = deviceProfile();
    modeHint.textContent = `${MODES[mode.value].hint}${mode.value === 'auto' ? ` Saat ini: ${MODES[actual].label} (RAM ${p.memory ?? '?'} GB, ${p.cores ?? '?'} inti).` : ''} Mode ini tidak mengubah file asli atau kualitas ekspor.`;
  };
  mode.addEventListener('change', paintHint);
  paintHint();
  const max = el('select', { 'data-setting': 'max-side' },
    el('option', { value: 'auto' }, 'Otomatis (ikut Mode Performa)'),
    el('option', { value: '2048' }, '2048 px (hemat memori)'), el('option', { value: '3072' }, '3072 px (seimbang)'), el('option', { value: '4096' }, '4096 px (kualitas tinggi)'));
  max.value = String(settings.maxImageSide ?? 'auto');
  if (max.value !== String(settings.maxImageSide ?? 'auto')) max.value = 'auto';
  const check = (value) => el('input', { type: 'checkbox', checked: value });
  const grid = check(settings.grid);
  const snap = check(settings.snap !== false);
  const checker = check(settings.checkerboard);
  const auto = check(settings.autosave !== false);
  const ask = check(settings.importPrompt !== 'never');
  const row = (label, input) => el('label', { class: 'field check' }, label, input);
  const answer = await openDialog({
    title: 'Pengaturan',
    confirm: 'Simpan',
    extra: 'Penyimpanan…',
    body: [field('Mode Performa', mode), modeHint, field('Batas sisi gambar kerja saat impor', max),
      row('Tanya saat impor gambar besar', ask), row('Simpan otomatis ke proyek', auto),
      row('Tampilkan grid', grid), row('Tempel otomatis ke tengah/tepi kanvas', snap), row('Latar kotak-kotak transparansi', checker),
      exportLocationControl(),
      el('div', { class: 'credit-mini' }, el('p', { class: 'note' }, 'Fodo Touch oleh Fadlan Shabila'),
        el('div', { class: 'credit-links' },
          el('a', { class: 'btn small', href: 'https://www.instagram.com/fdxyttza/', target: '_blank', rel: 'noopener noreferrer', 'data-credit': 'instagram' }, 'Instagram @fdxyttza'),
          el('a', { class: 'btn small', href: 'https://www.tiktok.com/@fadlansh4', target: '_blank', rel: 'noopener noreferrer', 'data-credit': 'tiktok' }, 'TikTok @fadlansh4')))],
  });
  if (!answer) return;
  Object.assign(settings, {
    maxImageSide: max.value === 'auto' ? 'auto' : Number(max.value), performanceMode: mode.value,
    importPrompt: ask.checked ? 'ask' : 'never', autosave: auto.checked,
    grid: grid.checked, snap: snap.checked, checkerboard: checker.checked,
  });
  saveSettings(settings);
  editor.applySettings();
  projects.applySettings();
  toast('Pengaturan disimpan');
  if (answer === 'extra') storageDialog();
}

/* ---------- Beranda ---------- */
const presetCard = (title, meta, ratio, onclick) => el('button', { type: 'button', class: 'preset', onclick },
  el('div', { class: 'preset-art' }, el('i', { style: `aspect-ratio:${ratio}` })),
  el('div', {}, title, el('small', {}, meta)));
$('#presets').append(
  ...PRESETS.map(([n, w, h], i) => presetCard(n, `${w} × ${h}`, `${w}/${h}`, () => newProjectDialog(i))),
  presetCard('Ukuran Kustom', `Maks. ${MAX_DOC} px`, '4/3', () => newProjectDialog('custom')));

const actions = {
  'open-image': () => pickFiles('open'),
  'add-image': () => pickFiles('add'),
  'new-project': () => newProjectDialog(),
  settings: settingsDialog,
  storage: storageDialog,
  home: showHome,
  'open-backup': () => { backupInput.value = ''; backupInput.click(); },
};
const backupInput = $('#backup-input');
backupInput.addEventListener('change', () => openBackup(backupInput.files[0]));
$$('[data-action]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.action]()));
$('#resume').addEventListener('click', showEditor);
fileInput.addEventListener('change', () => handleFiles([...fileInput.files], fileMode));

/* ---------- Drag & drop ---------- */
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
let depth = 0;
const hint = (show) => { $('#drop-hint').hidden = !show; };
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; hint(true); } });
window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; hint(false); } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  hint(false);
  if ($('#dialog').open) return;
  handleFiles([...e.dataTransfer.files], $('#editor').hidden ? 'open' : 'add');
});

paintScreen('home');

/* Halaman kembali dari cache back/forward atau tab kembali aktif: koneksi penyimpanan bisa sudah mati. */
window.addEventListener('pageshow', (e) => { if (e.persisted) { resetStorage(); if (!$('#home').hidden) { paintRecent(); paintDrafts(); } } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#home').hidden) { paintRecent(); paintDrafts(); } });

installColorPicker();
loadSavedFonts();

/* Kait pengujian otomatis: hanya aktif dengan ?test di alamat. Tidak dipakai pengguna biasa. */
if (new URLSearchParams(location.search).has('test')) window.__fodo = { editor, projects, draft, settings };
