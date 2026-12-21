/**
 * Menyerahkan file ke pengguna.
 *  - dijalankan sendiri     : tautan unduhan biasa, plus "Bagikan" bila perangkat mendukung
 *  - halaman terbitan Claude: unduhan langsung diblokir, harus lewat kemampuan `downloads`
 */
import { toast, openDialog } from './ui.js';
import { el } from './utils.js';
import { saveToExportLocation } from './platform/export-location.js';
import { ExportLocationError } from './platform/errors.js';

const hosted = !!window.claude?.use;
const hostDownloads = hosted ? window.claude.use('downloads') : null;

export async function deliverFile(blob, filename) {
  if (hosted) {
    const downloads = await hostDownloads;
    if (!downloads) { toast('Tampilan ini tidak bisa menyimpan file'); return; }
    try {
      await downloads.save({ filename, data: blob });
      toast('File disimpan');
    } catch (error) {
      const messages = {
        declined: 'Unduhan dibatalkan',
        host_unavailable: 'Aplikasi ini tidak bisa menyimpan file. Buka halaman di browser.',
        rate_limited: 'Tunggu sebentar lalu coba lagi',
        too_large: 'File terlalu besar. Perkecil resolusi ekspor.',
      };
      toast(messages[error?.code] || 'Gagal menyimpan file');
    }
    return;
  }
  // Phase 13: folder ekspor pilihan pengguna (Web: File System Access; Android: SAF/MediaStore lewat adapter)
  try {
    const saved = await saveToExportLocation(blob, filename, {
      onInaccessible: () => openDialog({
        title: 'Folder ekspor tidak bisa diakses',
        body: el('p', {}, 'Folder yang dipilih sebelumnya sudah tidak ada atau izinnya dicabut. Pilih folder baru, atau pakai unduhan biasa kali ini.'),
        confirm: 'Pilih folder baru', cancel: 'Unduhan biasa',
      }),
    });
    if (saved) { toast(`Disimpan ke ${saved.label}: ${saved.filename}`); return saved; }
  } catch (error) {
    toast(error instanceof ExportLocationError ? `${error.message} Memakai unduhan biasa.` : 'Gagal menyimpan ke folder ekspor. Memakai unduhan biasa.');
  }
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('Unduhan dimulai');
  return null;
}

export function shareButton(blob, filename) {
  if (hosted || !navigator.canShare) return null;
  const files = [new File([blob], filename, { type: blob.type })];
  if (!navigator.canShare({ files })) return null;
  return el('button', {
    type: 'button', class: 'btn small field',
    onclick: () => navigator.share({ files }).catch(() => {}),
  }, 'Bagikan…');
}
