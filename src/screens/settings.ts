import { WORDS } from '../data';
import { countProgress } from '../srs';
import { BackupError, makeBackup, parseBackup, restoreBackup, state } from '../store';
import type { AppState } from '../types';
import { $, go } from '../ui';
import { isInstalled } from '../install';
import { openInstall } from './install';

function say(msg: string): void {
  $('backupMsg').textContent = msg;
}

function backupFileName(now = new Date()): string {
  const d = now.toISOString().slice(0, 10);
  return `french-1000-progress-${d}.json`;
}

function describe(s: AppState): string {
  const c = countProgress(WORDS, s.p, Date.now(), new Set(s.k));
  return `${c.learning} learning · ${c.mastered} mastered · ${c.known} known`;
}

async function exportProgress(): Promise<void> {
  const name = backupFileName();
  const text = JSON.stringify(makeBackup(state), null, 1);
  const file = new File([text], name, { type: 'application/json' });
  // On phones, the share sheet is the reliable way to save a file ("Save to Files").
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try {
      await nav.share({ files: [file], title: 'French 1000 backup' });
      say('Backup ready: ' + name);
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') say("Couldn't share the backup. Try again.");
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say('Saved ' + name);
}

let pending: AppState | null = null;

async function readImport(file: File): Promise<void> {
  try {
    pending = parseBackup(await file.text());
  } catch (e) {
    pending = null;
    say(e instanceof BackupError ? e.message : "Couldn't read that file.");
    return;
  }
  $('importSummary').textContent = `This backup has ${describe(pending)}. Right now this device has ${describe(state)}.`;
  $<HTMLDialogElement>('importDlg').showModal();
}

export function renderSettings(): void {
  $('setInstallRow').style.display = isInstalled() ? 'none' : '';
}

export function initSettings(): void {
  $('btnSetBack').onclick = () => go('home');
  $('btnSetInstall').onclick = () => openInstall('settings');
  $('btnExport').onclick = () => void exportProgress();
  const input = $<HTMLInputElement>('importFile');
  $('btnImport').onclick = () => {
    say('');
    input.value = '';
    input.click();
  };
  input.onchange = () => {
    const f = input.files?.[0];
    input.value = ''; // so choosing the same file again still counts as a change
    if (f) void readImport(f);
  };
  const dlg = $<HTMLDialogElement>('importDlg');
  $('btnImportCancel').onclick = () => {
    pending = null;
    dlg.close();
  };
  $('btnImportOk').onclick = async () => {
    dlg.close();
    if (!pending) return;
    const s = pending;
    pending = null;
    await restoreBackup(s);
    say('Progress restored: ' + describe(state) + '.');
  };
}
