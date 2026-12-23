/** Antarmuka penyimpanan: manajer project dan pengaturan lokasi ekspor (Web & Android memakai komponen yang sama). */
import { $, el, formatBytes } from './utils.js';
import { icon } from './icons.js';
import { openDialog, toast } from './ui.js';
import { storageEstimate } from './storage.js';
import { describeLocation, canPickFolder, chooseFolder, resetLocation } from './platform/export-location.js';
import { platformName } from './platform/index.js';

const fmtDate = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const iconButton = (name, label, onclick, props = {}) => {
  const b = el('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick, ...props });
  b.innerHTML = icon(name);
  return b;
};

/** Baris "Lokasi ekspor": menampilkan folder aktif, tombol pilih/atur ulang. onChange(label) dipanggil setelah berubah. */
export function exportLocationControl({ onChange } = {}) {
  const label = el('b', { 'data-export-location': '' }, '…');
  const note = el('small', {});
  const pick = el('button', { type: 'button', class: 'btn small', 'data-export-pick': '' }, 'Pilih folder…');
  const reset = el('button', { type: 'button', class: 'btn small', 'data-export-reset': '' }, 'Atur ulang');

  async function refresh() {
    const info = await describeLocation().catch(() => ({ custom: false, label: 'Folder Unduhan browser' }));
    label.textContent = info.label;
    const android = platformName() === 'android';
    pick.hidden = !canPickFolder();
    reset.hidden = !info.custom;
    note.textContent = info.custom
      ? 'Setiap ekspor otomatis disimpan di sini.'
      : android ? 'Lokasi awal. Pilih folder lain kapan saja.'
        : canPickFolder() ? 'Browser akan mengunduh ke folder Unduhan. Pilih folder agar ekspor langsung tersimpan di sana.'
          : 'Browser ini mengunduh ke folder Unduhan bawaan. Memilih folder tersedia di Chrome/Edge desktop dan aplikasi Android.';
    onChange?.(info.label);
  }
  pick.addEventListener('click', async () => {
    try {
      const chosen = await chooseFolder();
      if (chosen) toast(`Lokasi ekspor: ${chosen.label}`);
    } catch (error) { toast(error.message || 'Folder tidak bisa dipilih'); }
    refresh();
  });
  reset.addEventListener('click', async () => { await resetLocation(); toast('Lokasi ekspor diatur ulang'); refresh(); });
  refresh();
  return el('div', { class: 'export-location' },
    el('div', { class: 'el-text' }, el('small', {}, 'Lokasi ekspor'), label, note),
    el('div', { class: 'el-actions' }, pick, reset));
}

/**
 * Manajer project. Mengembalikan { open: meta } (pengguna memilih membuka project), 'new' (project baru), atau null.
 * Hapus dan ganti nama dikonfirmasi di baris itu sendiri (satu dialog tidak bisa menumpuk dialog lain).
 */
export async function openStorageManager({ projects, settings, saveSettings, currentId }) {
  const dialog = $('#dialog');
  let result = null;
  const summary = el('p', { class: 'pm-summary', 'data-pm-summary': '' }, 'Memuat…');
  const list = el('div', { class: 'pm-list', 'data-pm-list': '' });
  let items = [];

  async function paintSummary() {
    const total = items.reduce((sum, m) => sum + (Number.isFinite(m.bytes) ? m.bytes : 0), 0);
    const est = await storageEstimate();
    const parts = [`${items.length} project · ${formatBytes(total)}`];
    if (est.usage != null && est.quota != null) parts.push(`browser: ${formatBytes(est.usage)} dari ${formatBytes(est.quota)}`);
    summary.replaceChildren(parts.join(' · '),
      est.persisted === false ? el('span', { class: 'pm-warn' }, ' Penyimpanan belum permanen: browser bisa menghapusnya saat ruang menipis.') : null);
  }

  function row(meta) {
    const name = el('b', { class: 'pm-name' }, meta.name);
    const sub = el('small', { class: 'pm-sub' }, `${meta.width} × ${meta.height} px · `, el('span', { 'data-pm-size': '' }, Number.isFinite(meta.bytes) ? formatBytes(meta.bytes) : 'menghitung…'), ` · ${fmtDate(meta.updatedAt)}`);
    const node = el('div', { class: 'pm-row', 'data-pm-id': meta.id },
      el('span', { class: 'pm-thumb' }, el('img', { src: meta.thumb, alt: '' })),
      el('div', { class: 'pm-info' }, name, sub, meta.id === currentId ? el('small', { class: 'pm-open-now' }, 'Sedang dibuka') : null));
    const actions = el('div', { class: 'pm-actions' });

    const showDefault = () => {
      actions.replaceChildren(
        el('button', { type: 'button', class: 'btn small', 'data-pm-open': '', onclick: () => { result = { open: meta }; dialog.close('ok'); } }, 'Buka'),
        iconButton('rename', `Ganti nama ${meta.name}`, showRename, { 'data-pm-rename': '' }),
        iconButton('trash', `Hapus ${meta.name}`, showDelete, { 'data-pm-delete': '' }));
      node.classList.remove('editing');
    };
    function showRename() {
      node.classList.add('editing');
      const input = el('input', { type: 'text', maxlength: '60', value: meta.name, 'aria-label': 'Nama project', 'data-pm-name-input': '' });
      const commit = async () => {
        try {
          meta.name = await projects.rename(meta.id, input.value);
          name.textContent = meta.name;
          toast('Nama diganti');
        } catch (error) { toast(error.message || 'Gagal mengganti nama'); }
        showDefault();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commit(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); showDefault(); }
      });
      actions.replaceChildren(input,
        el('button', { type: 'button', class: 'btn small primary', 'data-pm-rename-ok': '', onclick: commit }, 'Simpan'),
        el('button', { type: 'button', class: 'btn small', onclick: showDefault }, 'Batal'));
      input.focus(); input.select();
    }
    function showDelete() {
      node.classList.add('editing');
      actions.replaceChildren(
        el('span', { class: 'pm-confirm' }, meta.id === currentId ? 'Project ini sedang dibuka. Hapus permanen dari perangkat?' : 'Hapus permanen dari perangkat ini?'),
        el('button', {
          type: 'button', class: 'btn small danger', 'data-pm-delete-ok': '',
          onclick: async () => {
            try { await projects.remove(meta.id); items = items.filter((m) => m.id !== meta.id); node.remove(); paintSummary(); toast('Project dihapus'); if (!items.length) paintEmpty(); }
            catch { toast('Gagal menghapus project'); showDefault(); }
          },
        }, 'Hapus'),
        el('button', { type: 'button', class: 'btn small', onclick: showDefault }, 'Batal'));
    }
    showDefault();
    node.append(actions);
    return node;
  }

  const paintEmpty = () => list.replaceChildren(el('p', { class: 'empty-state', 'data-pm-empty': '' }, 'Belum ada project tersimpan. Tombol Simpan di editor (atau Simpan otomatis) akan menaruhnya di sini.'));

  async function load() {
    try { items = await projects.list(); }
    catch { list.replaceChildren(el('p', { class: 'empty-state' }, 'Penyimpanan browser tidak menjawab (atau mode privat).')); summary.textContent = ''; return; }
    if (!items.length) paintEmpty(); else list.replaceChildren(...items.map(row));
    await paintSummary();
    // project Phase 12 belum mencatat ukuran: hitung satu per satu di latar
    for (const meta of items) {
      if (Number.isFinite(meta.bytes)) continue;
      try {
        meta.bytes = await projects.sizeOf(meta);
        const target = list.querySelector(`[data-pm-id="${meta.id}"] [data-pm-size]`);
        if (target) target.textContent = formatBytes(meta.bytes);
      } catch { /* abaikan satu project rusak */ }
    }
    paintSummary();
  }

  const autosave = el('input', { type: 'checkbox', checked: settings.autosave !== false, 'data-pm-autosave': '' });
  autosave.addEventListener('change', () => {
    settings.autosave = autosave.checked;
    saveSettings(settings);
    projects.applySettings();
    toast(autosave.checked ? 'Simpan otomatis aktif' : 'Simpan otomatis mati');
  });

  dialog.classList.add('wide');
  load();
  const answer = await openDialog({
    title: 'Penyimpanan & project',
    confirm: 'Tutup', cancel: null, extra: 'Project baru',
    body: [
      summary,
      el('label', { class: 'field check' }, 'Simpan otomatis ke project', autosave),
      list,
      exportLocationControl(),
      el('p', { class: 'note' }, 'Project disimpan di perangkat ini (IndexedDB) lengkap dengan layer yang masih bisa diedit, dan tidak memakai cloud. Menghapus data situs di browser juga menghapus project; gunakan "Simpan file cadangan" di tab Properti untuk salinan luar.'),
    ],
  });
  dialog.classList.remove('wide');
  if (result) return result;
  return answer === 'extra' ? 'new' : null;
}
